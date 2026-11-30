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
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SURF } from './paths.js'
import { memoryDbInfo } from './memory-db.js'

const BACKUPS = path.join(SURF, 'backups')
const NOTEPAD = path.join(SURF, 'notepad')
const MAX_BACKUPS = 20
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

export function listBackups() {
  fs.mkdirSync(BACKUPS, { recursive: true })
  const items = []
  for (const name of safe(() => fs.readdirSync(BACKUPS), [])) {
    const dir = path.join(BACKUPS, name)
    const meta = readMeta(dir)
    if (!meta) continue
    let size = Number(meta.bytes) || 0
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
  const name = 'memory-' + stamp()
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
    const meta = {
      name,
      createdAt: new Date().toISOString(),
      role: info.role,
      source: info.file,
      bytes: size,
      notepad: Boolean(notepad),
      by
    }
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
    // 只保留最近 keep 份；删的是本目录下的旧备份，不动别的东西。
    const all = listBackups().items
    for (const old of all.slice(Math.max(1, Number(keep) || MAX_BACKUPS))) {
      if (old.name === name) continue
      safe(() => fs.rmSync(old.dir, { recursive: true, force: true }), null)
    }
    return { ok: true, ...meta, size }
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
  const memory = restoreMemory(path.join(dir, 'memory.db'))
  if (!memory.ok) return memory
  const notepad = restoreNotepad(dir)
  return { ok: true, name: wanted, memory, notepad, by, restoredAt: new Date().toISOString() }
}

export function backupInfo() {
  return { ok: true, dir: BACKUPS, notepad: NOTEPAD, max: MAX_BACKUPS }
}
