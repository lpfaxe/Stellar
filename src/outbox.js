/**
 * 出站消息 outbox：连接类失败时暂存，账号上线 / 定时器到点后补发。
 * 不做业务判断；只负责持久化、去重、上限/过期、退避重试、按目标保序和失败分类。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEDUPE_MS = 10 * 60_000;
const DEFAULT_TTL_MS = 24 * 60 * 60_000;
const DEFAULT_MAX = 60;
const DEFAULT_MAX_TRIES = 12;
const DEFAULT_RETRY_BASE_MS = 30_000;
const DEFAULT_RETRY_MAX_MS = 15 * 60_000;

function safeRead(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

function hashOf(kind, id, text) {
  return crypto.createHash('sha256').update(`${kind}\0${id}\0${text}`).digest('hex').slice(0, 24);
}

function targetKey(entry) {
  return `${entry.kind}:${entry.id}`;
}

function retryDelay(tries, base, max) {
  const n = Math.max(1, Number(tries) || 1);
  return Math.min(max, base * (2 ** Math.min(6, n - 1)));
}

export function createOutbox({
  file,
  send,
  isConnectionError = () => false,
  now = () => Date.now(),
  max = DEFAULT_MAX,
  ttlMs = DEFAULT_TTL_MS,
  maxTries = DEFAULT_MAX_TRIES,
  retryBaseMs = DEFAULT_RETRY_BASE_MS,
  retryMaxMs = DEFAULT_RETRY_MAX_MS,
  log = () => {},
} = {}) {
  if (!file || typeof send !== 'function') throw new Error('outbox 需要 file 和 send');
  let entries = safeRead(file);
  const recent = new Map(); // hash -> sentAt
  let flushing = false;

  function cleanRecent(t) {
    for (const [key, at] of recent) if (t - at > DEDUPE_MS) recent.delete(key);
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
      fs.renameSync(tmp, file);
    } catch (error) {
      log(`[outbox] 写入失败：${String(error?.message ?? error)}`);
    }
  }

  function push(kind, id, text, { replyToMessageId = null, atUserId = null } = {}) {
    const body = String(text ?? '');
    if (!body || !kind || id == null) return false;
    const t = now();
    cleanRecent(t);
    const hash = hashOf(kind, String(id), body);
    if (recent.has(hash)) return false;
    if (entries.some((e) => e.hash === hash && t - Number(e.at) < DEDUPE_MS)) return false;
    if (entries.length >= max) {
      entries.shift();
      log('[outbox] 队列已满，丢弃最旧一条');
    }
    // 入队时 outbox 还没真正尝试过（bridge 是在发送失败后才 push），tries 从 0 算；
    // nextTryAt 先设成现在，让「手动立刻补发 / 策略错误直接丢弃」能马上处理；
    // outbox 自己失败一次才 +1，第一次重试等 30 秒，之后指数退避。
    entries.push({
      hash, kind: String(kind), id: String(id), text: body,
      replyToMessageId, atUserId, at: t, tries: 0,
      lastTryAt: t, nextTryAt: t,
    });
    save();
    return true;
  }

  /** 正常发送成功后调用：记指纹，并清掉同文本的待补发项（模型自己重试成功时避免双发）。 */
  function markSent(kind, id, text) {
    const body = String(text ?? '');
    if (!body || !kind || id == null) return;
    const hash = hashOf(kind, String(id), body);
    recent.set(hash, now());
    const before = entries.length;
    entries = entries.filter((e) => e.hash !== hash);
    if (entries.length !== before) save();
  }

  function stats() {
    const t = now();
    let due = 0;
    let nextAt = 0;
    let oldestAt = 0;
    for (const e of entries) {
      const at = Number(e.nextTryAt) || 0;
      if (!at || at <= t) due += 1;
      if (at && (!nextAt || at < nextAt)) nextAt = at;
      const born = Number(e.at) || 0;
      if (born && (!oldestAt || born < oldestAt)) oldestAt = born;
    }
    return { count: entries.length, due, nextAt, oldestAt, flushing };
  }

  function snapshot() {
    return entries.map((e) => ({
      kind: String(e.kind || ''),
      id: String(e.id || ''),
      text: String(e.text || ''),
      replyToMessageId: e.replyToMessageId ?? null,
      atUserId: e.atUserId ?? null,
      at: Number(e.at) || 0,
      tries: Number(e.tries) || 0,
      lastTryAt: Number(e.lastTryAt) || 0,
      nextTryAt: Number(e.nextTryAt) || 0,
      lastError: String(e.lastError || ''),
    }));
  }

  async function flush(reason = 'manual') {
    if (flushing) return { ok: false, skipped: 'busy', sent: 0, left: entries.length };
    const t = now();
    const beforeExpire = entries.length;
    entries = entries.filter((e) => {
      if (t - Number(e.at) <= ttlMs) return true;
      log(`[outbox] 过期丢弃 ${e.kind}:${e.id}`);
      return false;
    });
    if (entries.length !== beforeExpire) save();
    if (!entries.length) { save(); return { ok: true, sent: 0, left: 0, retried: 0, dropped: 0 }; }
    flushing = true;
    let sent = 0;
    let retried = 0;
    let dropped = 0;
    const blocked = new Set(); // 同一目标前一条没发出去，后面的不能超车
    try {
      const keep = [];
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const key = targetKey(entry);
        if (blocked.has(key)) { keep.push(entry); continue; }
        if (Number(entry.nextTryAt) > t) {
          blocked.add(key);
          keep.push(entry);
          continue;
        }
        if (Number(entry.tries) >= maxTries) {
          log(`[outbox] 超过重试上限，丢弃 ${entry.kind}:${entry.id}`);
          dropped += 1;
          continue;
        }
        try {
          await send(entry);
          sent += 1;
          recent.set(entry.hash, now());
          log(`[outbox] 补发成功 ${entry.kind}:${entry.id}`);
        } catch (error) {
          if (isConnectionError(error)) {
            entry.tries = Number(entry.tries || 0) + 1;
            entry.lastTryAt = t;
            entry.lastError = String(error?.message ?? error).slice(0, 300);
            if (entry.tries >= maxTries) {
              log(`[outbox] 超过重试上限，丢弃 ${entry.kind}:${entry.id}`);
              dropped += 1;
              continue;
            }
            entry.nextTryAt = t + retryDelay(entry.tries, retryBaseMs, retryMaxMs);
            keep.push(entry);
            blocked.add(key);
            retried += 1;
            log(`[outbox] 补发仍失败，${entry.kind}:${entry.id} 第 ${entry.tries}/${maxTries} 次，${Math.round((entry.nextTryAt - t) / 1000)} 秒后再试`);
          } else {
            log(`[outbox] 非连接错误，丢弃 ${entry.kind}:${entry.id}：${String(error?.message ?? error).slice(0, 200)}`);
            dropped += 1;
          }
        }
      }
      entries = keep;
      save();
      const s = stats();
      log(`[outbox] 补发结束（触发：${reason}）：成功 ${sent}，重试 ${retried}，丢弃 ${dropped}，剩余 ${entries.length}，下次 ${s.nextAt ? new Date(s.nextAt).toLocaleTimeString('zh-CN', { hour12: false }) : '—'}`);
      return { ok: true, sent, retried, dropped, left: entries.length, nextAt: s.nextAt };
    } finally {
      flushing = false;
    }
  }

  return { push, markSent, flush, stats, snapshot, _entries: () => entries.slice() };
}
