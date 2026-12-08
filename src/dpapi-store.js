// Windows DPAPI（CurrentUser）封装：只经 stdin/stdout 传 base64，不把明文放进命令行。
// 用途：credentials.json / owner-credentials.json 与备份库密钥的静态加密。
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PS1 = path.join(HERE, '..', 'scripts', 'dpapi.ps1');
const POWERSHELL = process.env.STELLAR_POWERSHELL || 'powershell.exe';

function run(mode, bytes) {
  const input = Buffer.from(bytes).toString('base64');
  let out = '';
  try {
    out = execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS1, mode], {
      input,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      timeout: 30000,
    });
  } catch (e) {
    throw new Error('DPAPI ' + mode + ' 失败（' + String(e && e.message || e).slice(0, 200) + '）');
  }
  const b64 = String(out || '').trim();
  if (!b64) throw new Error('DPAPI ' + mode + ' 返回空');
  return Buffer.from(b64, 'base64');
}

export function dpapiProtect(buffer) { return run('protect', buffer); }
export function dpapiUnprotect(buffer) { return run('unprotect', buffer); }
