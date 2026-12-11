// 扩展工具代理（MCP 进程侧）。
//
// 扩展跑在插件进程里，MCP 是另一个进程；两者通过 <state>/extensions/registry.json 交接：
//   · 插件里的 ExtensionHost 启动一个只绑 127.0.0.1 的小 HTTP 服务，并写 registry；
//   · 这里启动时读 registry，把每个扩展工具注册成 MCP 工具；
//   · 调用时把参数 POST 回插件进程，由扩展自己的 handler 执行。
//
// 这样 MCP 不需要 import 扩展代码，扩展停用后工具也会在下一轮刷新里消失。
import fs from 'node:fs';

const NAME_RE = /^stellar_ext_([a-z][a-z0-9_-]{1,31})_([a-z][a-z0-9_]{0,31})$/;
const INPUT_TYPES = new Set(['string', 'number', 'integer', 'boolean']);
const MAX_TOOLS = 50;

export function parseRegistry(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('扩展注册表不是对象');
  const tools = Array.isArray(raw.tools) ? raw.tools : [];
  if (tools.length > MAX_TOOLS) throw new Error('扩展工具超过 ' + MAX_TOOLS + ' 个');
  const parsed = [];
  const seen = new Set();
  for (const item of tools) {
    const name = String(item?.name ?? '').trim();
    const match = NAME_RE.exec(name);
    if (!match) throw new Error('扩展工具名不合法：' + name);
    if (match[1] !== String(item?.extId ?? '') || match[2] !== String(item?.tool ?? '')) {
      throw new Error('扩展工具名与 extId/tool 不一致：' + name);
    }
    if (seen.has(name)) throw new Error('扩展工具重复：' + name);
    seen.add(name);
    const input = {};
    for (const [key, def] of Object.entries(item?.input && typeof item.input === 'object' ? item.input : {})) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) throw new Error('扩展工具参数名不合法：' + key);
      const type = String(def?.type ?? '').toLowerCase();
      if (!INPUT_TYPES.has(type)) throw new Error('扩展工具参数 ' + key + ' 类型不合法：' + type);
      input[key] = {
        type,
        required: def?.required === true,
        description: String(def?.description ?? '').slice(0, 300),
      };
    }
    parsed.push({
      name,
      extId: match[1],
      tool: match[2],
      description: String(item?.description ?? name).slice(0, 1000),
      input,
    });
  }
  if (parsed.length > 0) {
    const port = Number(raw.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('扩展工具服务端口不合法');
    if (String(raw.token ?? '').length < 16) throw new Error('扩展工具服务令牌不合法');
  }
  return {
    port: parsed.length > 0 ? Number(raw.port) : 0,
    token: parsed.length > 0 ? String(raw.token) : '',
    tools: parsed,
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

export function buildZodShape(input, z) {
  const shape = {};
  for (const [key, def] of Object.entries(input ?? {})) {
    let schema;
    if (def.type === 'integer') schema = z.number().int();
    else if (def.type === 'number') schema = z.number();
    else if (def.type === 'boolean') schema = z.boolean();
    else schema = z.string();
    if (def.description) schema = schema.describe(def.description);
    shape[key] = def.required ? schema : schema.optional();
  }
  return shape;
}

function textResult(text, isError = false) {
  return { content: [{ type: 'text', text: String(text).slice(0, 8000) }], isError };
}

function normalizeContent(payload) {
  if (payload && typeof payload === 'object' && Array.isArray(payload.content)) {
    return { content: payload.content, ...(payload.isError === true ? { isError: true } : {}) };
  }
  if (Array.isArray(payload)) return { content: payload };
  return textResult(typeof payload === 'string' ? payload : JSON.stringify(payload ?? null));
}

export async function callHostTool(registry, tool, args = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  timer.unref?.();
  try {
    const res = await fetch('http://127.0.0.1:' + registry.port + '/tool', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ext-token': registry.token },
      body: JSON.stringify({ extId: tool.extId, name: tool.tool, args }),
      signal: controller.signal,
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) {
      const code = body?.code || 'EXT_HTTP_' + res.status;
      const error = body?.error || ('扩展工具服务 HTTP ' + res.status);
      const hint = body?.hint || '在控制台「开发者面板 → 扩展」看这个扩展的日志，确认它还在运行';
      return textResult(JSON.stringify({ ok: false, code, error, hint }), true);
    }
    if (body && body.ok === false) {
      return textResult(JSON.stringify({
        ok: false,
        code: body.code || 'EXT_TOOL_ERROR',
        error: body.error || '扩展工具执行失败',
        hint: body.hint || '到控制台「开发者面板 → 扩展」查看日志',
      }), true);
    }
    return normalizeContent(body);
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return textResult(JSON.stringify({
      ok: false,
      code: aborted ? 'EXT_TOOL_TIMEOUT' : 'EXT_HOST_UNREACHABLE',
      error: aborted ? '扩展工具超过 35 秒没有返回' : ('连不上扩展工具服务：' + (error?.message ?? error)),
      hint: '确认 DSH 插件还在运行；如果刚启用/停用扩展，等几秒或重启 DSH 让 MCP 刷新',
    }), true);
  } finally {
    clearTimeout(timer);
  }
}

export function installExtensionTools(server, { registryFile, z, log = () => {}, watchIntervalMs = 1500 } = {}) {
  if (!registryFile) throw new Error('installExtensionTools 需要 registryFile');
  const installed = new Map();
  let signature = '';
  let stopped = false;

  function uninstallAll() {
    for (const [name, entry] of installed) {
      try { entry.handle?.remove?.(); } catch (error) { log('[ext] 移除工具 ' + name + ' 失败：' + (error?.message ?? error)); }
    }
    installed.clear();
  }

  async function sync() {
    if (stopped) return;
    let text = '';
    try {
      text = fs.readFileSync(registryFile, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') log('[ext] 读扩展注册表失败：' + (error?.message ?? error));
      if (installed.size > 0) {
        uninstallAll();
        signature = '';
        server.sendToolListChanged?.();
      }
      return;
    }
    let registry;
    try {
      registry = parseRegistry(JSON.parse(text.replace(/^\uFEFF/, '')));
    } catch (error) {
      // 写一半/坏文件：保留已有工具，等下一次 watch 刷新，避免一次坏读把工具全摘掉。
      log('[ext] 扩展注册表不可用：' + (error?.message ?? error));
      return;
    }
    const next = JSON.stringify({ port: registry.port, tools: registry.tools });
    if (next === signature) return;
    uninstallAll();
    signature = next;
    if (registry.tools.length === 0) {
      server.sendToolListChanged?.();
      return;
    }
    for (const tool of registry.tools) {
      try {
        const handle = server.tool(tool.name, tool.description, buildZodShape(tool.input, z), async (args) => callHostTool(registry, tool, args));
        if (!handle) {
          log('[ext] 工具 ' + tool.name + ' 没有注册成功（可能被 profile/topic 过滤）');
          continue;
        }
        installed.set(tool.name, { handle, tool });
      } catch (error) {
        log('[ext] 注册工具 ' + tool.name + ' 失败：' + (error?.message ?? error));
      }
    }
    server.sendToolListChanged?.();
    log('[ext] 已装载 ' + installed.size + ' 个扩展工具');
  }

  const initial = sync().catch((error) => log('[ext] 首次装载扩展工具失败：' + (error?.message ?? error)));
  let watcher = null;
  try {
    watcher = fs.watchFile(registryFile, { interval: Math.max(500, Number(watchIntervalMs) || 1500) }, () => {
      sync().catch((error) => log('[ext] 刷新扩展工具失败：' + (error?.message ?? error)));
    });
    watcher.unref?.();
  } catch (error) {
    log('[ext] 监听扩展注册表失败：' + (error?.message ?? error));
  }

  return {
    sync,
    ready: initial,
    names: () => [...installed.keys()],
    stop: () => {
      stopped = true;
      if (watcher) fs.unwatchFile(registryFile);
      uninstallAll();
      server.sendToolListChanged?.();
    },
  };
}
