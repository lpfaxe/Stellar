// B站账号凭据的加密读写。
// 文件格式：首行 STELLAR-DPAPI-1，随后是 DPAPI(CurrentUser) 密文的 base64。
// 兼容旧明文 JSON：读得到就按旧格式返回，写回时自动加密。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { dpapiProtect, dpapiUnprotect } from './dpapi-store.js';

export const CRED_MAGIC = 'STELLAR-DPAPI-1\n';

export function accountBiliDir(home = os.homedir()) {
  return path.join(process.env.DSH_HOME || path.join(home, '.dsh'), 'stellar', 'bili');
}

export function credentialsPath(name = 'credentials.json', home = os.homedir()) {
  return path.join(accountBiliDir(home), name);
}

function parsePlain(raw) {
  let text = String(raw || '');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return JSON.parse(text);
}

export function decryptCredentialsFile(raw) {
  const text = String(raw || '');
  if (text.startsWith(CRED_MAGIC)) {
    const b64 = text.slice(CRED_MAGIC.length).trim();
    if (!b64) throw new Error('凭据密文为空');
    const plain = dpapiUnprotect(Buffer.from(b64, 'base64')).toString('utf8');
    return parsePlain(plain);
  }
  return parsePlain(text);
}

export function encryptCredentialsJson(obj) {
  const plain = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  return CRED_MAGIC + dpapiProtect(plain).toString('base64') + '\n';
}

const cache = new Map();

export function readCredentials(name = 'credentials.json', home = os.homedir()) {
  return readCredentialsFile(credentialsPath(name, home));
}

export function readCredentialsFile(file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const stamp = stat.mtimeMs + ':' + stat.size;
  const hit = cache.get(file);
  if (hit && hit.stamp === stamp) return hit.data;
  const data = decryptCredentialsFile(fs.readFileSync(file, 'utf8'));
  cache.set(file, { stamp, data });
  return data;
}

export function writeCredentials(obj, name = 'credentials.json', home = os.homedir()) {
  return writeCredentialsFile(obj, credentialsPath(name, home));
}

export function writeCredentialsFile(obj, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, encryptCredentialsJson(obj), { mode: 0o600 });
  fs.renameSync(tmp, file);
  cache.delete(file);
  materialized.delete(file);
  return { file, encrypted: true };
}

export function credentialsInfo(name = 'credentials.json', home = os.homedir()) {
  const file = credentialsPath(name, home);
  try {
    const st = fs.statSync(file);
    const head = fs.readFileSync(file, 'utf8').slice(0, CRED_MAGIC.length);
    return { file, exists: true, encrypted: head === CRED_MAGIC, bytes: st.size, mtime: st.mtimeMs };
  } catch {
    return { file, exists: false, encrypted: false, bytes: 0, mtime: 0 };
  }
}

// ── 兼容层：把 DPAPI 密文临时解成明文文件，供旧代码按路径读取 ─────────────
// canonical 一直是密文；明文只落在系统临时目录、仅当前进程可读，进程退出即删。
// 新代码应优先用 readCredentialsFile()，不要长期依赖 materializeCredentials()。

const materialized = new Map();
let cleaned = false;

function tempDir() {
  return path.join(os.tmpdir(), 'stellar-cred');
}

function cleanupTemp() {
  try {
    for (const entry of materialized.values()) {
      try { fs.rmSync(entry.temp, { force: true }); } catch {}
    }
    materialized.clear();
  } catch {}
}

function cleanStaleTemp() {
  if (cleaned) return;
  cleaned = true;
  try {
    const dir = tempDir();
    const now = Date.now();
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      try {
        const st = fs.statSync(file);
        if (now - st.mtimeMs > 6 * 60 * 60 * 1000) fs.rmSync(file, { force: true });
      } catch {}
    }
  } catch {}
}

process.once('exit', cleanupTemp);

export function materializeCredentials(name = 'credentials.json', canonical = null) {
  const file = canonical || credentialsPath(name);
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const raw = fs.readFileSync(file, 'utf8');
  if (!raw.startsWith(CRED_MAGIC)) return file;
  const stamp = st.mtimeMs + ':' + st.size;
  const hit = materialized.get(file);
  if (hit && hit.stamp === stamp && fs.existsSync(hit.temp)) return hit.temp;
  cleanStaleTemp();
  const data = decryptCredentialsFile(raw);
  const dir = tempDir();
  fs.mkdirSync(dir, { recursive: true });
  const tag = crypto.createHash('sha256').update(file + ':' + process.pid).digest('hex').slice(0, 10);
  const temp = path.join(dir, process.pid + '-' + tag + '-' + name);
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  materialized.set(file, { stamp, temp });
  return temp;
}
