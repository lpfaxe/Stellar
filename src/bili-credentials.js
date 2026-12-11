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

/**
 * 读凭据，读不到就抛错 —— 给「必须登录才能用」的脚本一条能看懂的失败，
 * 而不是在后续代码里出现 undefined 或一个看不懂的 JSON 解析错误。
 */
export function readCredentialsStrict(file) {
  try {
    const data = readCredentialsFile(file);
    if (!data) throw new Error('凭据文件不存在');
    return data;
  } catch (error) {
    const why = String(error && error.message || error).slice(0, 160);
    throw new Error('B站 凭据读不出来（' + why + '）——去控制台「B站」页扫码登录一次；如果刚扫过还是这样，把控制台输出发给主人');
  }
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


