// 备份库加密：7z AES-256 + DPAPI 保管口令。
// 备份目录里只留 meta.json（不含秘密）与 payload.7z（加密）；口令文件本身用 DPAPI(CurrentUser) 包裹。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { SURF } from './paths.js'
import { pluginImport } from './plugin-root.js'

const { dpapiProtect, dpapiUnprotect } = await pluginImport('src/dpapi-store.js')

const BACKUPS = path.join(SURF, 'backups')
export const PASSWORD_FILE = path.join(BACKUPS, '.backup-password.dpapi')
export const ARCHIVE_NAME = 'payload.7z'
const SEVEN_ZIP = process.env.STELLAR_7Z || 'C:/Program Files/7-Zip/7z.exe'

function sevenZipBin() {
  if (fs.existsSync(SEVEN_ZIP)) return SEVEN_ZIP
  return '7z'
}

export function backupPassword() {
  const env = String(process.env.STELLAR_BACKUP_PASSWORD || '')
  if (env) return env
  fs.mkdirSync(BACKUPS, { recursive: true })
  if (fs.existsSync(PASSWORD_FILE)) {
    const raw = fs.readFileSync(PASSWORD_FILE)
    const plain = dpapiUnprotect(raw).toString('utf8').trim()
    if (!plain) throw new Error('备份口令为空')
    return plain
  }
  const password = crypto.randomBytes(32).toString('base64url')
  fs.writeFileSync(PASSWORD_FILE, dpapiProtect(Buffer.from(password, 'utf8')), { mode: 0o600 })
  return password
}

function run7z(args, options = {}) {
  const r = spawnSync(sevenZipBin(), args, {
    windowsHide: true,
    stdio: 'ignore',
    timeout: 10 * 60 * 1000,
    ...options,
  })
  if (r.error) throw new Error('7z 启动失败：' + String(r.error.message || r.error))
  if (r.status !== 0) throw new Error('7z 退出码 ' + r.status)
  return r
}

/** 把 cwd 下的 files 压成一个带密码的 7z（连文件名一起加密）。 */
export function archiveFiles({ cwd, files, archive, password }) {
  const list = files.filter((f) => fs.existsSync(path.join(cwd, f)))
  if (!list.length) throw new Error('没有可打包的文件')
  fs.mkdirSync(path.dirname(archive), { recursive: true })
  run7z(['a', '-t7z', '-mhe=on', '-mx=5', '-p' + password, archive, ...list], { cwd })
  if (!fs.existsSync(archive)) throw new Error('7z 没有生成压缩包')
  return fs.statSync(archive).size
}

/** 解到 outDir（必须为空或不存在的目录）。 */
export function extractArchive({ archive, outDir, password }) {
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })
  run7z(['x', '-y', '-p' + password, '-o' + outDir, archive])
  return outDir
}

export function archivePath(dir) {
  return path.join(dir, ARCHIVE_NAME)
}

export function isEncryptedBackup(meta, dir) {
  try { return Boolean(meta && meta.encrypted) || fs.existsSync(archivePath(dir)) } catch { return false }
}
