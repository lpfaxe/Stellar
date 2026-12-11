/**
 * 扩展接口（给后续功能用：杀戮尖塔启动器、B站自主直播、更多平台……）。
 *
 * 设计目标：新功能不需要改合体插件的主流程。
 *   · 扩展包放 extensions/<id>/，带 manifest.json + entry；
 *   · 默认 **disabled**，必须在设置窗口里显式打开（代码执行权不能默认给）；
 *   · 扩展拿到一个受控 API：配置、路径、平台适配器、身份对齐、记忆、桥接控制、
 *     B站工具链、事件总线、自己的 HTTP 路由；
 *   · 平台（贴吧）不是硬编码：扩展可以用 api.registerPlatform(adapter) 接入，
 *     主流程的身份对齐/记忆同步/设置窗口会自动看到它。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  BILI_AI_DIR, BILI_CONFIG, BILI_CRED, BILI_MJS,
  EXTENSIONS_DIR, PLUGIN_ROOT, QQBOT_ROOT, QQ_CONFIG,
  STATE_DIR, findNodeExe,
} from './paths.js';
import { EXT_STATE_FILE } from './paths.js';
import { backupFile, readJson, writeJsonAtomic } from './store.js';

const MANIFEST_FILE = 'manifest.json';
const EXT_REGISTRY_FILE = path.join(STATE_DIR, 'extensions', 'registry.json');
const EXT_CARD_TABS = new Set(['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer']);
const EXT_TOOL_INPUT_TYPES = new Set(['string', 'number', 'integer', 'boolean']);
const EXT_MAX_CARD_HTML = 200_000;
const EXT_MAX_TOOL_TIMEOUT_MS = 30_000;
// Node fetch（undici）有一份「危险端口」黑名单；工具服务若被系统随机分到其中某个端口，
// MCP 侧 fetch 会直接 bad port，扩展工具看起来像没装。绑定后校验一次，命中就换端口重绑。
const FETCH_BLOCKED_PORTS = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95,
  101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179,
  389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601,
  636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 5060, 5061, 6000, 6566,
  6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

function stringArray(value, limit = 50) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item ?? '').trim()).filter(Boolean).slice(0, limit);
}

function normalizeToolInput(input) {
  if (input == null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('工具 input 必须是一个对象');
  const out = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) throw new Error(`工具参数名不合法：${key}`);
    const def = typeof raw === 'string' ? { type: raw } : raw;
    const type = String(def?.type ?? '').toLowerCase();
    if (!EXT_TOOL_INPUT_TYPES.has(type)) throw new Error(`工具参数 ${key} 的类型只能是 string / number / integer / boolean`);
    out[key] = {
      type,
      required: def?.required === true,
      description: String(def?.description ?? '').slice(0, 300),
    };
  }
  return out;
}

function sanitizeCardHtml(input) {
  let html = String(input ?? '');
  if (html.length > EXT_MAX_CARD_HTML) throw new Error(`卡片 HTML 超过 ${EXT_MAX_CARD_HTML} 字符`);
  html = html.replace(/<\s*(script|iframe|object|embed|link|meta|base|form|style)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  html = html.replace(/<\s*(script|iframe|object|embed|link|meta|base|form)\b[^>]*\/?>/gi, '');
  html = html.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/\s+srcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
  return html;
}

function normalizeManifest(raw, dirName, baseDir = EXTENSIONS_DIR) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? dirName).trim();
  if (!/^[a-z][a-z0-9_-]{1,31}$/.test(id)) return null;
  return {
    id,
    name: String(raw.name ?? id).slice(0, 60),
    version: String(raw.version ?? '0.0.0').slice(0, 20),
    description: String(raw.description ?? '').slice(0, 300),
    entry: String(raw.entry ?? 'index.js'),
    enabled: raw.enabled === true,
    capabilities: Array.isArray(raw.capabilities) ? raw.capabilities.map(String).slice(0, 20) : [],
    platforms: Array.isArray(raw.platforms) ? raw.platforms.map(String).slice(0, 10) : [],
    requiresRestart: raw.requiresRestart === true,
    author: String(raw.author ?? '').slice(0, 60),
    permissions: {
      tools: stringArray(raw.permissions?.tools, 50),
      cards: stringArray(raw.permissions?.cards, 50),
      jobs: stringArray(raw.permissions?.jobs, 20),
    },
    dir: path.join(baseDir, dirName),
  };
}

function readJsonBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error(`请求体超过 ${limit} 字节`);
        error.code = 'EXT_BODY_TOO_LARGE';
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        const error = new Error('请求体不是合法 JSON');
        error.code = 'EXT_BODY_INVALID';
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function endJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(body);
}

async function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`扩展工具执行超过 ${timeoutMs} 毫秒`);
      error.code = 'EXT_TOOL_TIMEOUT';
      reject(error);
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export class ExtensionHost {
  constructor({ platforms, memory, bridge, log = () => {}, extensionsDir = EXTENSIONS_DIR, stateDir = STATE_DIR, registryFile = EXT_REGISTRY_FILE } = {}) {
    this.platforms = platforms;
    this.memory = memory;
    this.bridge = bridge;
    this.log = log;
    this.extensionsDir = extensionsDir;
    this.stateDir = stateDir;
    this.registryFile = registryFile;
    this.active = new Map(); // id -> { manifest, disposers, routes, module, tools, cards, jobs }
    this.listeners = new Map();
    this.toolServer = null;
    this.toolServerReady = null;
    this.toolToken = '';
    this.toolPort = 0;
    this.stateFile = path.join(stateDir, 'extensions.json');
    this.state = this.readState();
  }

  readState() {
    const raw = readJson(this.stateFile, {}) ?? {};
    return {
      enabled: raw.enabled && typeof raw.enabled === 'object' ? raw.enabled : {},
      config: raw.config && typeof raw.config === 'object' ? raw.config : {},
    };
  }

  writeState() {
    backupFile(this.stateFile, 'extensions');
    writeJsonAtomic(this.stateFile, this.state);
  }

  discover() {
    let entries = [];
    try { entries = fs.readdirSync(this.extensionsDir, { withFileTypes: true }); } catch { return []; }
    const manifests = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.extensionsDir, entry.name, MANIFEST_FILE), 'utf8'));
        const manifest = normalizeManifest(raw, entry.name, this.extensionsDir);
        if (manifest) manifests.push(manifest);
      } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    }
    return manifests.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }

  isEnabled(id) {
    const manifest = this.discover().find((item) => item.id === id);
    if (!manifest) return false;
    return this.state.enabled[id] === true || (this.state.enabled[id] === undefined && manifest.enabled === true);
  }

  setEnabled(id, enabled) {
    const manifest = this.discover().find((item) => item.id === id);
    if (!manifest) throw new Error(`扩展不存在：${id}`);
    this.state.enabled[id] = Boolean(enabled);
    this.writeState();
    if (this.state.enabled[id]) return this.activate(id);
    return this.deactivate(id);
  }

  getConfig(id) {
    return this.state.config[id] ?? {};
  }

  setConfig(id, config) {
    this.state.config[id] = config && typeof config === 'object' ? config : {};
    this.writeState();
    return this.state.config[id];
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  emit(event, payload) {
    for (const handler of this.listeners.get(event) ?? []) {
      try { handler(payload); } catch (error) { this.log(`[ext] 事件 ${event} 处理失败：${error?.message ?? error}`); }
    }
    for (const { manifest } of this.active.values()) {
      const module = this.active.get(manifest.id)?.module;
      const fn = module?.onEvent;
      if (typeof fn === 'function') {
        try { fn(event, payload); } catch (error) { this.log(`[ext:${manifest.id}] 事件 ${event} 失败：${error?.message ?? error}`); }
      }
    }
  }

  async activate(id) {
    if (this.active.has(id)) return { ok: true, already: true };
    const manifest = this.discover().find((item) => item.id === id);
    if (!manifest) throw new Error(`扩展不存在：${id}`);
    if (!this.isEnabled(id)) return { ok: false, error: '扩展没有启用' };
    const entry = path.join(manifest.dir, manifest.entry);
    if (!fs.existsSync(entry)) return { ok: false, error: `找不到入口：${entry}` };
    let mod;
    try {
      mod = await import(`${pathToFileURL(entry).href}?v=${crypto.randomUUID()}`);
    } catch (error) {
      return { ok: false, error: `加载失败：${error?.message ?? error}` };
    }
    const disposers = [];
    const routes = [];
    const tools = [];
    const cards = [];
    const jobs = [];
    const api = this.createApi(manifest, disposers, routes, tools, cards, jobs);
    try {
      const activateFn = mod.activate ?? mod.default?.activate ?? mod.default;
      if (typeof activateFn !== 'function') throw new Error('入口没有导出 activate(api)');
      await activateFn(api);
    } catch (error) {
      for (const dispose of disposers.reverse()) { try { dispose?.(); } catch {} }
      return { ok: false, error: `激活失败：${error?.message ?? error}` };
    }
    this.active.set(id, { manifest, disposers, routes, module: mod, api, tools, cards, jobs });
    await this.publishRegistry();
    this.log(`[ext] 已启用 ${manifest.name}（${id}）`);
    this.emit('extension.activated', { id });
    return {
      ok: true,
      manifest,
      routes: routes.map((route) => `${route.method} ${route.path}`),
      tools: tools.map((tool) => tool.name),
      cards: cards.map((card) => card.id),
      jobs: jobs.map((job) => job.id),
    };
  }

  async deactivate(id) {
    const record = this.active.get(id);
    if (!record) return { ok: true, already: true };
    for (const dispose of record.disposers.reverse()) { try { dispose?.(); } catch { /* 可忽略：原逻辑有意兜底 */ } }
    this.active.delete(id);
    await this.publishRegistry();
    this.log(`[ext] 已停用 ${id}`);
    this.emit('extension.deactivated', { id });
    return { ok: true };
  }

  createApi(manifest, disposers, routes, tools, cards, jobs) {
    const dataDir = path.join(this.stateDir, 'extensions', manifest.id);
    try { fs.mkdirSync(dataDir, { recursive: true }); } catch { /* 可忽略：原逻辑有意兜底 */ }
    const api = {
      id: manifest.id,
      manifest,
      dataDir,
      log: (...args) => this.log(`[ext:${manifest.id}]`, ...args),
      paths: {
        pluginRoot: PLUGIN_ROOT,
        qqbotRoot: QQBOT_ROOT,
        dshState: STATE_DIR,
        qqConfig: QQ_CONFIG,
        biliConfig: BILI_CONFIG,
        biliCred: BILI_CRED,
        biliDir: BILI_AI_DIR,
        biliMcp: BILI_MJS,
      },
      config: {
        get: () => this.getConfig(manifest.id),
        set: (value) => this.setConfig(manifest.id, value),
      },
      platforms: this.platforms,
      registerPlatform: (adapter) => {
        const dispose = this.platforms.register(adapter, `extension:${manifest.id}`);
        disposers.push(dispose);
        return dispose;
      },
      registerRoute: (method, routePath, handler) => {
        const normalizedMethod = String(method ?? 'GET').toUpperCase();
        const normalizedPath = `/${String(routePath ?? '').replace(/^\/+/, '')}`;
        if (typeof handler !== 'function') throw new Error('route handler 必须是函数');
        const record = { method: normalizedMethod, path: normalizedPath, handler };
        routes.push(record);
        return () => {
          const index = routes.indexOf(record);
          if (index >= 0) routes.splice(index, 1);
        };
      },
      // 扩展工具：名字统一为 stellar_ext_<id>_<name>，只允许 manifest.permissions.tools
      // 里声明过的名字；宿主写 <state>/extensions/registry.json 给 MCP 进程读取。
      registerTool: (tool) => {
        const name = String(tool?.name ?? '').trim();
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) throw new Error(`工具名不合法：${name}（小写字母开头，只含 a-z0-9_）`);
        if (!manifest.permissions.tools.includes(name)) throw new Error(`工具 ${name} 没有在 manifest.permissions.tools 里声明`);
        if (tools.some((item) => item.name === name)) throw new Error(`工具重复注册：${name}`);
        if (typeof tool?.handler !== 'function') throw new Error(`工具 ${name} 缺少 handler 函数`);
        const record = {
          name,
          description: String(tool?.description ?? name).slice(0, 1000),
          input: normalizeToolInput(tool?.input),
          handler: tool.handler,
        };
        tools.push(record);
        this.publishRegistrySoon();
        const dispose = () => {
          const index = tools.indexOf(record);
          if (index >= 0) tools.splice(index, 1);
          this.publishRegistrySoon();
        };
        disposers.push(dispose);
        return dispose;
      },
      registerCard: (card) => {
        const name = String(card?.id ?? '').trim();
        if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name)) throw new Error(`卡片 id 不合法：${name}`);
        if (!manifest.permissions.cards.includes(name)) throw new Error(`卡片 ${name} 没有在 manifest.permissions.cards 里声明`);
        const tab = String(card?.tab ?? 'settings').trim();
        if (!EXT_CARD_TABS.has(tab)) throw new Error(`卡片 ${name} 的 tab 不合法：${tab}`);
        if (cards.some((item) => item.id === name)) throw new Error(`卡片重复注册：${name}`);
        const record = {
          id: name,
          title: String(card?.title ?? name).slice(0, 80),
          tab,
          order: Number.isFinite(Number(card?.order)) ? Number(card.order) : 500,
          html: sanitizeCardHtml(card?.html ?? ''),
        };
        cards.push(record);
        this.publishRegistrySoon();
        const dispose = () => {
          const index = cards.indexOf(record);
          if (index >= 0) cards.splice(index, 1);
          this.publishRegistrySoon();
        };
        disposers.push(dispose);
        return dispose;
      },
      registerJob: (job) => {
        const name = String(job?.id ?? '').trim();
        if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name)) throw new Error(`任务 id 不合法：${name}`);
        if (!manifest.permissions.jobs.includes(name)) throw new Error(`任务 ${name} 没有在 manifest.permissions.jobs 里声明`);
        if (typeof job?.run !== 'function') throw new Error(`任务 ${name} 缺少 run 函数`);
        const everyMs = Math.max(1000, Math.min(24 * 60 * 60 * 1000, Number(job?.everyMs) || 60_000));
        if (jobs.some((item) => item.id === name)) throw new Error(`任务重复注册：${name}`);
        const record = { id: name, everyMs, run: job.run, timer: null };
        record.timer = setInterval(() => {
          Promise.resolve()
            .then(() => record.run())
            .catch((error) => this.log(`[ext:${manifest.id}] 任务 ${name} 失败：${error?.message ?? error}`));
        }, everyMs);
        record.timer.unref?.();
        jobs.push(record);
        this.publishRegistrySoon();
        const dispose = () => {
          clearInterval(record.timer);
          const index = jobs.indexOf(record);
          if (index >= 0) jobs.splice(index, 1);
          this.publishRegistrySoon();
        };
        disposers.push(dispose);
        return dispose;
      },
      on: (event, handler) => {
        const dispose = this.on(event, handler);
        disposers.push(dispose);
        return dispose;
      },
      emit: (event, payload) => this.emit(event, payload),
      memory: this.memory,
      bridge: this.bridge,
      bili: {
        run: (args = [], options = {}) => this.execBili(args, options),
      },
      qq: {
        readConfig: () => readJson(QQ_CONFIG, {}),
      },
      crypto: { randomUUID: () => crypto.randomUUID() },
    };
    return api;
  }

  async ensureToolServer() {
    if (this.toolServerReady) {
      await this.toolServerReady;
      return { port: this.toolPort, token: this.toolToken };
    }
    this.toolToken = crypto.randomBytes(24).toString('hex');
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (req.method !== 'POST' || url.pathname !== '/tool') {
          return endJson(res, 404, { ok: false, code: 'EXT_ROUTE_NOT_FOUND', error: '扩展工具服务只接受 POST /tool', hint: '检查调用路径' });
        }
        const token = String(req.headers['x-ext-token'] ?? '');
        const expected = Buffer.from(this.toolToken);
        const got = Buffer.from(token);
        if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) {
          return endJson(res, 401, { ok: false, code: 'EXT_UNAUTHORIZED', error: '扩展工具服务需要令牌', hint: '重启 DSH，让 MCP 进程重新读取扩展注册表' });
        }
        const body = await readJsonBody(req);
        const extId = String(body?.extId ?? '');
        const name = String(body?.name ?? '');
        const record = this.active.get(extId);
        const tool = record?.tools.find((item) => item.name === name);
        if (!record || !tool) {
          return endJson(res, 404, { ok: false, code: 'EXT_TOOL_NOT_FOUND', error: '扩展工具不存在或扩展已停用', hint: '在控制台重新启用这个扩展，然后重试' });
        }
        const args = body?.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {};
        let result;
        try {
          result = await withTimeout(Promise.resolve().then(() => tool.handler(args, { extId, manifest: record.manifest })), EXT_MAX_TOOL_TIMEOUT_MS);
        } catch (error) {
          const code = error?.code === 'EXT_TOOL_TIMEOUT' ? 'EXT_TOOL_TIMEOUT' : 'EXT_TOOL_ERROR';
          return endJson(res, 200, {
            ok: false,
            code,
            error: String(error?.message ?? error),
            hint: code === 'EXT_TOOL_TIMEOUT' ? '工具执行超过 30 秒；把耗时逻辑拆小，或改成注册任务' : '到控制台「开发者面板 → 扩展」查看日志',
          });
        }
        const payload = result && typeof result === 'object' && Array.isArray(result.content)
          ? result
          : { content: Array.isArray(result) ? result : [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result ?? null) }] };
        return endJson(res, 200, payload);
      } catch (error) {
        const code = error?.code === 'EXT_BODY_TOO_LARGE' || error?.code === 'EXT_BODY_INVALID' ? error.code : 'EXT_TOOL_ERROR';
        const status = code === 'EXT_BODY_TOO_LARGE' || code === 'EXT_BODY_INVALID' ? 400 : 200;
        return endJson(res, status, { ok: false, code, error: String(error?.message ?? error), hint: '检查请求体；仍然失败就到控制台看日志' });
      }
    });
    this.toolServer = server;
    this.toolServerReady = new Promise((resolve, reject) => {
      const onError = (error) => {
        cleanup();
        this.toolServer = null;
        this.toolServerReady = null;
        this.toolPort = 0;
        reject(error);
      };
      const onListening = () => {
        cleanup();
        this.toolPort = server.address().port;
        this.log('[ext] 扩展工具服务已监听 127.0.0.1:' + this.toolPort);
        resolve();
      };
      const cleanup = () => {
        server.off('error', onError);
        server.off('listening', onListening);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(0, '127.0.0.1');
    });
    await this.toolServerReady;
    if (FETCH_BLOCKED_PORTS.has(this.toolPort)) {
      this.log('[ext] 随机端口 ' + this.toolPort + ' 在 fetch 禁用列表里，换一个端口重绑');
      await new Promise((resolve) => server.close(() => resolve()));
      this.toolServer = null;
      this.toolServerReady = null;
      this.toolPort = 0;
      return this.ensureToolServer();
    }
    return { port: this.toolPort, token: this.toolToken };
  }

  publishRegistry() {
    const build = async () => {
      const tools = [];
      const cards = [];
      const jobs = [];
      for (const [extId, record] of this.active) {
        for (const tool of record.tools) {
          tools.push({ name: 'stellar_ext_' + extId + '_' + tool.name, extId, tool: tool.name, description: tool.description, input: tool.input });
        }
        for (const card of record.cards) {
          cards.push({ id: 'ext_' + extId + '_' + card.id, extId, title: card.title, tab: card.tab, order: card.order, html: card.html });
        }
        for (const job of record.jobs) {
          jobs.push({ extId, id: job.id, everyMs: job.everyMs });
        }
      }
      if (tools.length > 0) await this.ensureToolServer();
      const registry = { version: 1, port: this.toolPort || 0, token: this.toolToken || '', tools, cards, jobs, updatedAt: Date.now() };
      writeJsonAtomic(this.registryFile, registry);
      this.registry = registry;
      const signature = JSON.stringify({ port: registry.port, tools, cards, jobs });
      if (signature !== this.registrySignature) {
        this.registrySignature = signature;
        this.log('[ext] 已刷新扩展注册表：' + tools.length + ' 个工具 / ' + cards.length + ' 张卡 / ' + jobs.length + ' 个任务');
      }
      return registry;
    };
    this.registryWrite = (this.registryWrite ?? Promise.resolve()).catch(() => {}).then(build);
    return this.registryWrite;
  }

  publishRegistrySoon() {
    this.publishRegistry().catch((error) => {
      this.log('[ext] 扩展注册表写入失败：' + (error?.message || error));
    });
  }

  execBili(args = [], { timeoutMs = 120_000 } = {}) {
    return new Promise((resolve) => {
      execFile(findNodeExe(), [BILI_MJS, ...args.map(String)], {
        cwd: path.dirname(BILI_MJS),
        timeout: Math.max(1000, Math.min(600_000, Number(timeoutMs) || 120_000)),
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      }, (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error?.code ?? 0,
          out: String(stdout ?? '').slice(-20_000),
          err: String(stderr ?? '').slice(-4000),
        });
      });
    });
  }

  /** 找到扩展注册的自定义路由（供主 HTTP 分发）。 */
  routeFor(id, method, routePath) {
    const record = this.active.get(id);
    if (!record) return null;
    const normalizedMethod = String(method ?? 'GET').toUpperCase();
    const normalizedPath = `/${String(routePath ?? '').replace(/^\/+/, '')}`;
    return record.routes.find((route) => route.method === normalizedMethod && route.path === normalizedPath) ?? null;
  }

  async activateEnabled() {
    const results = [];
    for (const manifest of this.discover()) {
      if (!this.isEnabled(manifest.id)) continue;
      results.push({ id: manifest.id, ...(await this.activate(manifest.id)) });
    }
    return results;
  }

  async deactivateAll() {
    for (const id of [...this.active.keys()]) await this.deactivate(id);
  }

  describe() {
    const manifests = this.discover();
    return manifests.map((manifest) => ({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      enabled: this.isEnabled(manifest.id),
      active: this.active.has(manifest.id),
      capabilities: manifest.capabilities,
      platforms: manifest.platforms,
      author: manifest.author,
      config: this.getConfig(manifest.id),
      permissions: manifest.permissions,
      routes: this.active.get(manifest.id)?.routes.map((route) => `${route.method} ${route.path}`) ?? [],
      tools: this.active.get(manifest.id)?.tools.map((tool) => tool.name) ?? [],
      cards: this.active.get(manifest.id)?.cards.map((card) => card.id) ?? [],
      jobs: this.active.get(manifest.id)?.jobs.map((job) => job.id) ?? [],
    }));
  }
}
