/* 记忆库与记事本的备份 / 恢复（P0）。
 *
 * 备份：对 memory.db 做 VACUUM INTO（一致性快照，不复制 WAL），
 *       连同 notepad/index.json + notes 放进 ~/.dsh/stellar/backups/<时间>/。
 * 恢复：逻辑恢复而不是替换文件 —— 桥接/DSH 可能还开着 memory.db，
 *       直接换主文件会让它们的连接看到旧 inode。这里 ATTACH 备份库，
 *       关外键、BEGIN IMMEDIATE、按表 DELETE + INSERT SELECT，最后
 *       foreign_key_check + FTS rebuild；失败整体 ROLLBACK。
 *       notepad 先改名为 .before-restore-<时间>，再整目录复制。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SURF } from './paths.js'
import { archiveFiles, archivePath, backupPassword, extractArchive, isEncryptedBackup, PASSWORD_FILE } from './backup-crypto.js'
import { memoryDbInfo } from './memory-db.js'
import { atomicWriteJson, readJson, todayKey } from './util.js'

const BACKUPS = path.join(SURF, 'backups')
const NOTEPAD = path.join(SURF, 'notepad')
const AUTO_FILE = path.join(SURF, 'state', 'backup-auto.json')
const MAX_BACKUPS = 20
const AUTO_AT = '07:00'
const AUTO_MAX_ATTEMPTS = 3
const AUTO_DEFAULT = Object.freeze({
  version: 1,
  enabled: true,
  at: AUTO_AT,
  lastDay: '',
  lastAt: '',
  lastAttemptDay: '',
  lastAttemptAt: '',
  attempts: 0,
  lastResult: '',
  lastError: '',
  updatedAt: '',
  updatedBy: ''
})
const TABLES = [
  'memory_scene_quote', 'memory_scene_edge', 'memory_topic_scene', 'memory_retrieval_log',
  'memory_page_history', 'memory_title_history', 'memory_page', 'memory_subject', 'memory_region',
  'memory_scene', 'zone_note', 'fragment', 'fact', 'profile', 'style_slice',
  'topic_participant', 'topic_msg', 'topic', 'cache_msg', 'job_state', 'search_doc', 'meta'
]

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
}

function safe(fn, dflt) { try { return fn() } catch { return dflt } }

function readMeta(file) {
  try { return JSON.parse(fs.readFileSync(path.join(file, 'meta.json'), 'utf8')) } catch { return null }
}

function dirSize(dir) {
  let bytes = 0
  const walk = (p) => {
    let items = []
    try { items = fs.readdirSync(p, { withFileTypes: true }) } catch { return }
    for (const it of items) {
      const f = path.join(p, it.name)
      if (it.isDirectory()) walk(f)
      else bytes += safe(() => fs.statSync(f).size, 0)
    }
  }
  walk(dir)
  return bytes
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true })
  fs.cpSync(from, to, { recursive: true, force: true, errorOnExist: false })
}

function isAutoBy(by) { return String(by || '').startsWith('auto') }

function normalizeAuto(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const at = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.at || '').trim()) ? String(r.at).trim() : AUTO_AT
  return {
    ...AUTO_DEFAULT,
    enabled: r.enabled !== false,
    at,
    lastDay: /^\d{4}-\d{2}-\d{2}$/.test(String(r.lastDay || '')) ? String(r.lastDay) : '',
    lastAt: typeof r.lastAt === 'string' ? r.lastAt : '',
    lastAttemptDay: /^\d{4}-\d{2}-\d{2}$/.test(String(r.lastAttemptDay || '')) ? String(r.lastAttemptDay) : '',
    lastAttemptAt: typeof r.lastAttemptAt === 'string' ? r.lastAttemptAt : '',
    attempts: Math.max(0, Math.min(AUTO_MAX_ATTEMPTS, Number(r.attempts) || 0)),
    lastResult: r.lastResult === 'ok' || r.lastResult === 'fail' ? r.lastResult : '',
    lastError: typeof r.lastError === 'string' ? r.lastError.slice(0, 300) : '',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
    updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : ''
  }
}

function nextAutoAt(at, now = new Date()) {
  const [h, m] = String(at || AUTO_AT).split(':').map(Number)
  const d = new Date(now.getTime())
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1)
  return d.toISOString()
}

export function readAutoBackup() {
  return normalizeAuto(readJson(AUTO_FILE, AUTO_DEFAULT))
}

export function autoBackupStatus(now = new Date()) {
  const auto = readAutoBackup()
  return { ok: true, ...auto, nextAt: auto.enabled ? nextAutoAt(auto.at, now) : null }
}

export function setAutoBackup({ enabled, at, by = 'panel' } = {}) {
  if (typeof enabled !== 'boolean') throw new Error('enabled 必须是 true 或 false')
  const current = readAutoBackup()
  const patch = { enabled, updatedAt: new Date().toISOString(), updatedBy: String(by) }
  if (at !== undefined) patch.at = at
  const out = normalizeAuto({ ...current, ...patch })
  atomicWriteJson(AUTO_FILE, out)
  return autoBackupStatus()
}

/** 到点就做一份；同一天最多试 3 次，成功或放弃后当天不再试。 */
export function runAutoBackupIfDue({ now = new Date() } = {}) {
  const auto = readAutoBackup()
  if (!auto.enabled) return { ok: true, skipped: 'disabled', auto }
  const today = todayKey(now)
  if (auto.lastDay === today) return { ok: true, skipped: 'done', auto }
  const [h, m] = auto.at.split(':').map(Number)
  const due = new Date(now.getTime())
  due.setHours(h, m, 0, 0)
  if (now.getTime() < due.getTime()) return { ok: true, skipped: 'not-due', auto }
  const tried = auto.lastAttemptDay === today ? auto.attempts : 0
  if (tried >= AUTO_MAX_ATTEMPTS) return { ok: true, skipped: 'gave-up', auto }

  let made
  try {
    made = createBackup({ by: 'auto' })
  } catch (e) {
    made = { ok: false, message: String(e && e.message || e) }
  }
  const base = {
    ...auto,
    lastAttemptDay: today,
    lastAttemptAt: now.toISOString(),
    attempts: tried + 1,
    updatedAt: now.toISOString(),
    updatedBy: 'auto'
  }
  if (made.ok) {
    base.lastDay = today
    base.lastAt = now.toISOString()
    base.lastResult = 'ok'
    base.lastError = ''
    base.attempts = 0
  } else {
    base.lastResult = 'fail'
    base.lastError = String(made.message || '备份失败').slice(0, 300)
  }
  atomicWriteJson(AUTO_FILE, base)
  return made.ok ? { ...made, created: true, auto: normalizeAuto(base) } : { ...made, auto: normalizeAuto(base) }
}

export function deleteBackup({ name, by = 'panel' } = {}) {
  const wanted = String(name || '').trim()
  if (!wanted || wanted.includes('..') || wanted.includes('/') || wanted.includes('\\') || wanted.includes(':') || path.basename(wanted) !== wanted) {
    return { ok: false, message: '备份名不合法' }
  }
  const dir = path.join(BACKUPS, wanted)
  const meta = readMeta(dir)
  if (!meta) return { ok: false, message: '找不到这个备份' }
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch (e) {
    return { ok: false, message: '删除失败：' + String(e && e.message || e) }
  }
  if (fs.existsSync(dir)) return { ok: false, message: '删除没有生效：' + wanted }
  return { ok: true, name: wanted, bytes: Number(meta.bytes) || 0, by }
}

export function listBackups() {
  fs.mkdirSync(BACKUPS, { recursive: true })
  const items = []
  for (const name of safe(() => fs.readdirSync(BACKUPS), [])) {
    const dir = path.join(BACKUPS, name)
    const meta = readMeta(dir)
    if (!meta) continue
    let size = Number(meta.bytes) || 0
    if (!size && isEncryptedBackup(meta, dir)) {
      size = safe(() => fs.statSync(archivePath(dir)).size, 0)
    }
    if (!size) size = dirSize(dir)
    items.push({ name, dir, ...meta, bytes: size })
  }
  items.sort((a, b) => String(b.createdAt || b.name).localeCompare(String(a.createdAt || a.name)))
  return { ok: true, dir: BACKUPS, count: items.length, items }
}

export function createBackup({ by = 'panel', keep = MAX_BACKUPS } = {}) {
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '记忆库还不存在，先让它写入一条记忆再备份' }
  fs.mkdirSync(BACKUPS, { recursive: true })
  const auto = isAutoBy(by)
  const baseName = (auto ? 'memory-auto-' : 'memory-') + stamp()
  // 同一秒连点两次也不能撞名：撞了 mkdir 会复用旧目录、VACUUM INTO 直接失败。
  let name = baseName
  for (let n = 2; fs.existsSync(path.join(BACKUPS, name)); n += 1) name = baseName + '-' + n
  const dir = path.join(BACKUPS, name)
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, 'memory.db')
  let db = null
  try {
    // 只读打开做快照：不会往主库写；VACUUM INTO 在同一事务里读到一致状态。
    db = new DatabaseSync(info.file, { readOnly: true })
    const escaped = target.replace(/'/g, "''")
    db.exec("VACUUM INTO '" + escaped + "'")
    db.close()
    db = null
    const size = fs.statSync(target).size
    const notepad = fs.existsSync(NOTEPAD)
    if (notepad) copyDir(NOTEPAD, path.join(dir, 'notepad'))
    // 2026-12-08 安全改造：备份目录里不再留明文 memory.db / notepad。
    // 先打包加密，成功后才删明文；任何一步失败都整目录回滚（不会留下半个明文备份）。
    const archive = archivePath(dir)
    const archiveBytes = archiveFiles({
      cwd: dir,
      files: ['memory.db', 'notepad'],
      archive,
      password: backupPassword(),
    })
    fs.rmSync(path.join(dir, 'memory.db'), { force: true })
    fs.rmSync(path.join(dir, 'notepad'), { recursive: true, force: true })
    const meta = {
      name,
      createdAt: new Date().toISOString(),
      role: info.role,
      source: info.file,
      bytes: archiveBytes,
      plainBytes: size,
      encrypted: true,
      format: '7z-aes256',
      notepad: Boolean(notepad),
      auto,
      by
    }
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
    // 自动备份只留最新一份：新的一份成功落盘后，把其它 auto 全删掉；
    // 手动备份不参与这个轮转，另外按最近 keep 份保留，两类互不挤占。
    // 顺序必须是「先做成新的，再删旧的」——中途失败时上一份还在。
    const all = listBackups().items
    const removed = []
    if (auto) {
      for (const old of all) {
        if (old.name === name || !isAutoBy(old.by)) continue
        safe(() => fs.rmSync(old.dir, { recursive: true, force: true }), null)
        if (!fs.existsSync(old.dir)) removed.push(old.name)
      }
    } else {
      const manual = all.filter((old) => !isAutoBy(old.by))
      for (const old of manual.slice(Math.max(1, Number(keep) || MAX_BACKUPS))) {
        if (old.name === name) continue
        safe(() => fs.rmSync(old.dir, { recursive: true, force: true }), null)
        if (!fs.existsSync(old.dir)) removed.push(old.name)
      }
    }
    return { ok: true, ...meta, size, removed }
  } catch (e) {
    safe(() => fs.rmSync(dir, { recursive: true, force: true }), null)
    return { ok: false, message: '备份失败：' + String(e && e.message || e) }
  } finally {
    if (db) safe(() => db.close(), null)
  }
}

function ensureTable(db, schema, table) {
  const row = db.prepare("SELECT name FROM " + schema + ".sqlite_master WHERE type='table' AND name=?").get(table)
  return Boolean(row)
}

function restoreMemory(backupFile) {
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '本机没有 memory.db，不能用逻辑恢复；请先把备份里的 memory.db 人工放回角色目录' }
  if (!fs.existsSync(backupFile)) return { ok: false, message: '备份里没有 memory.db' }
  const db = new DatabaseSync(info.file)
  try {
    db.exec('PRAGMA foreign_keys = OFF')
    db.exec("ATTACH DATABASE '" + backupFile.replace(/'/g, "''") + "' AS bak")
    const liveVersion = safe(() => Number(db.prepare("SELECT v FROM meta WHERE k='schema_version'").get()?.v) || 0, 0)
    const bakVersion = safe(() => Number(db.prepare("SELECT v FROM bak.meta WHERE k='schema_version'").get()?.v) || 0, 0)
    if (!liveVersion || !bakVersion) return { ok: false, message: '读不到 schema_version，拒绝恢复' }
    if (liveVersion !== bakVersion) {
      return { ok: false, message: '备份 schema v' + bakVersion + ' 与当前库 v' + liveVersion + ' 不一致：先重启 DSH 升级，或不要恢复' }
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const table of TABLES) {
        if (!ensureTable(db, 'main', table) || !ensureTable(db, 'bak', table)) continue
        db.exec('DELETE FROM main.' + table)
        db.exec('INSERT INTO main.' + table + ' SELECT * FROM bak.' + table)
      }
      const bad = db.prepare('PRAGMA main.foreign_key_check').all()
      if (bad && bad.length) throw new Error('外键检查失败，回滚：' + JSON.stringify(bad.slice(0, 3)))
      if (ensureTable(db, 'main', 'search_doc')) {
        // 触发器会同步 FTS，但显式 rebuild 一次兜住外部内容表的历史空洞。
        safe(() => db.exec("INSERT INTO search_fts(search_fts) VALUES('rebuild')"), null)
      }
      db.exec('COMMIT')
      return { ok: true, schemaVersion: liveVersion, tables: TABLES.length }
    } catch (e) {
      safe(() => db.exec('ROLLBACK'), null)
      return { ok: false, message: '恢复失败，已回滚：' + String(e && e.message || e) }
    }
  } catch (e) {
    return { ok: false, message: '恢复失败：' + String(e && e.message || e) }
  } finally {
    safe(() => db.exec('DETACH DATABASE bak'), null)
    safe(() => db.close(), null)
  }
}

function restoreNotepad(backupDir) {
  const src = path.join(backupDir, 'notepad')
  if (!fs.existsSync(src)) return { ok: true, skipped: true }
  const old = NOTEPAD + '.before-restore-' + stamp()
  if (fs.existsSync(NOTEPAD)) safe(() => fs.renameSync(NOTEPAD, old), null)
  fs.mkdirSync(path.dirname(NOTEPAD), { recursive: true })
  copyDir(src, NOTEPAD)
  return { ok: true, previous: fs.existsSync(old) ? old : '' }
}

export function restoreBackup({ name, by = 'panel' } = {}) {
  const wanted = String(name || '').trim()
  if (!wanted) return { ok: false, message: '缺少备份名' }
  if (wanted.includes('..') || wanted.includes('/') || wanted.includes('\\')) return { ok: false, message: '备份名不合法' }
  const dir = path.join(BACKUPS, wanted)
  const meta = readMeta(dir)
  if (!meta) return { ok: false, message: '找不到这个备份' }
  if (isEncryptedBackup(meta, dir)) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-restore-'))
    try {
      extractArchive({ archive: archivePath(dir), outDir: tmp, password: backupPassword() })
      const memory = restoreMemory(path.join(tmp, 'memory.db'))
      if (!memory.ok) return memory
      const notepad = restoreNotepad(tmp)
      return { ok: true, name: wanted, encrypted: true, memory, notepad, by, restoredAt: new Date().toISOString() }
    } catch (e) {
      return { ok: false, code: 'BACKUP_DECRYPT_FAILED', message: '备份解密/解压失败：' + String(e && e.message || e), hint: '确认 7-Zip 已安装且备份口令未丢失；口令在 ' + PASSWORD_FILE } }
    finally {
      safe(() => fs.rmSync(tmp, { recursive: true, force: true }), null)
    }
  }
  const memory = restoreMemory(path.join(dir, 'memory.db'))
  if (!memory.ok) return memory
  const notepad = restoreNotepad(dir)
  return { ok: true, name: wanted, encrypted: false, memory, notepad, by, restoredAt: new Date().toISOString() }
}

export function backupInfo() {
  return { ok: true, dir: BACKUPS, notepad: NOTEPAD, max: MAX_BACKUPS, auto: autoBackupStatus() }
}
