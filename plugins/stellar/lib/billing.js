/**
 * 账单自动写入：把 token 账本 + 遥测生成到
 *   <stateDir>/billing/index.md
 *   <stateDir>/billing/characters/<id>/summary.md
 *   <stateDir>/billing/conversations/<group|private>.md
 *
 * 只读文件、写 Markdown；不调用模型。默认启动 30 秒后生成一次，之后每 10 分钟刷新。
 * 采用按字节偏移的增量读取与无变更跳过写盘，避免随日志增长每 10 分钟阻塞事件循环。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  buildBillingReport, renderCharacterBill, renderConversationBill, renderIndex,
} from '../../../src/billing-report.js';

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function readHeadBytes(file, len = 128) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.allocUnsafe(len);
    const n = fs.readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* 可忽略：清理/关闭失败不影响主流程 */ } }
  }
}

function readRangeUtf8(file, start, end) {
  if (end <= start) return '';
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.allocUnsafe(end - start);
    const n = fs.readSync(fd, buf, 0, buf.length, start);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* 可忽略：清理/关闭失败不影响主流程 */ } }
  }
}

function fileId(value) {
  return String(value ?? '').trim().replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'unknown';
}

function writeAtomicIfChanged(file, text) {
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

/**
 * @param {object} opts
 * @param {string} opts.stateDir        ~/.dsh/stellar
 * @param {string} opts.qqRoot          仓库根（state/token-usage.jsonl 所在）
 * @param {() => object|null} opts.readCurrentCharacter
 * @param {(msg:string, err?:unknown)=>void} [opts.log]
 * @param {number} [opts.intervalMs]     默认 10 分钟；0 = 不自动刷新
 */
export function createBillingService({
  stateDir,
  qqRoot,
  readCurrentCharacter = () => null,
  log = () => {},
  intervalMs = 10 * 60 * 1000,
} = {}) {
  const outDir = path.join(stateDir, 'billing');
  const ledgerFile = path.join(qqRoot, 'state', 'token-usage.jsonl');
  const bridgeFile = path.join(qqRoot, 'state', 'context-telemetry-bridge.jsonl');
  const pluginFile = path.join(stateDir, 'context-telemetry-plugin.jsonl');
  let timer = null;
  let running = false;
  let last = null;

  const textCache = new Map();
  const jsonlCache = new Map();

  function readTextIncremental(file) {
    let st;
    try { st = fs.statSync(file); } catch { textCache.delete(file); return ''; }
    const headLen = Math.min(128, st.size);
    const prev = textCache.get(file);
    if (prev && prev.size === st.size && prev.mtimeMs === st.mtimeMs) return prev.text;
    const head = headLen > 0 ? readHeadBytes(file, headLen) : '';
    if (prev && st.size >= prev.size && prev.head && head.startsWith(prev.head.slice(0, Math.min(64, prev.head.length)))) {
      const delta = readRangeUtf8(file, prev.size, st.size);
      const nextText = prev.text + delta;
      textCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, head: prev.head, text: nextText });
      return nextText;
    }
    const text = readText(file);
    textCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, head, text });
    return text;
  }

  function readJsonlIncremental(file) {
    let st;
    try { st = fs.statSync(file); } catch { jsonlCache.delete(file); return []; }
    const prev = jsonlCache.get(file);
    if (prev && prev.size === st.size && prev.mtimeMs === st.mtimeMs) return prev.records;
    const headLen = Math.min(128, st.size);
    const head = headLen > 0 ? readHeadBytes(file, headLen) : '';
    if (prev && st.size >= prev.size && prev.head && head.startsWith(prev.head.slice(0, Math.min(64, prev.head.length)))) {
      const delta = prev.partial + readRangeUtf8(file, prev.size, st.size);
      const lines = delta.split('\n');
      const partial = lines.pop() ?? '';
      const added = [];
      for (const line of lines) {
        if (!line.trim()) continue;
        try { added.push(JSON.parse(line)); } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      }
      const records = added.length ? prev.records.concat(added) : prev.records;
      jsonlCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, head: prev.head, partial, records });
      return records;
    }
    const raw = readText(file);
    const lines = raw.split('\n');
    const partial = raw.endsWith('\n') || !raw ? '' : (lines.pop() ?? '');
    const records = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      try { records.push(JSON.parse(line)); } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    }
    jsonlCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, head, partial, records });
    return records;
  }

  function generate() {
    if (running) return last;
    running = true;
    try {
      const current = (() => { try { return readCurrentCharacter(); } catch { return null; } })();
      const index = readJson(path.join(stateDir, 'characters', 'index.json'), { characters: [] });
      const characterCount = Array.isArray(index?.characters) ? index.characters.length : 0;
      const report = buildBillingReport({
        ledgerText: readTextIncremental(ledgerFile),
        telemetryRecords: [...readJsonlIncremental(bridgeFile), ...readJsonlIncremental(pluginFile)],
        currentCharacterId: String(current?.id ?? ''),
        currentCharacterName: String(current?.name ?? ''),
        characterCount,
      });

      const characters = [];
      const conversations = [];
      for (const c of report.characters) {
        const id = c.id || '_unattributed';
        writeAtomicIfChanged(path.join(outDir, 'characters', fileId(id), 'summary.md'), renderCharacterBill({
          characterId: c.id,
          name: c.name || (c.id ? c.id : '未归因'),
          agg: c.agg,
          turns: c.turns,
          telemetry: report.telemetry,
          conversationRows: c.conversations,
          attribution: c.attribution,
          includeUnattributed: c.attribution === 'single-character',
        }));
        characters.push({ id, name: c.name || (c.id ? c.id : '未归因'), cost: c.agg.cost, calls: c.agg.calls });
      }
      for (const c of report.conversations) {
        writeAtomicIfChanged(path.join(outDir, 'conversations', c.file), renderConversationBill({
          key: c.key,
          agg: c.agg,
          turns: c.turns,
          telemetry: report.telemetry,
        }));
        conversations.push({ key: c.key, file: c.file, cost: c.agg.cost, calls: c.agg.calls });
      }
      writeAtomicIfChanged(path.join(outDir, 'index.md'), renderIndex({ conversations, characters }));
      last = {
        ok: true,
        at: Date.now(),
        dir: outDir,
        characters: characters.length,
        conversations: conversations.length,
        totalCost: report.ledger.reduce((n, r) => n + r.cost, 0),
      };
      return last;
    } catch (error) {
      log(`[billing] 生成失败：${String(error?.message ?? error).slice(0, 200)}`);
      last = { ok: false, at: Date.now(), error: String(error?.message ?? error) };
      return last;
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer || !intervalMs || intervalMs <= 0) return;
    const first = setTimeout(() => { try { generate(); } catch { /* 可忽略但留证：定时器失败保持原行为 */ console.error('[swallow] 定时器失败，已按原行为继续:', '') } }, 30_000);
    first.unref?.();
    timer = setInterval(() => { try { generate(); } catch { /* 可忽略但留证：定时器失败保持原行为 */ console.error('[swallow] 定时器失败，已按原行为继续:', '') } }, Math.max(60_000, Number(intervalMs) || 600000));
    timer.unref?.();
  }

  function dispose() {
    if (timer) clearInterval(timer);
    timer = null;
    textCache.clear();
    jsonlCache.clear();
  }

  return { generate, start, dispose, outDir, last: () => last };
}
