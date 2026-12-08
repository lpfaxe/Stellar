/* 记事本只读面板：~/ .dsh/stellar/notepad/index.json + notes/<file>。
 * 写入仍由她的工具负责，这里只列和读，避免控制台和工具两边各写一套格式。 */
import fs from 'node:fs'
import path from 'node:path'
import { SURF } from './paths.js'

const DIR = path.join(SURF, 'notepad')
const INDEX = path.join(DIR, 'index.json')

function readIndex() {
  try { return JSON.parse(fs.readFileSync(INDEX, 'utf8')) } catch { return { version: 1, notes: [] } }
}

export function listNotes() {
  const idx = readIndex()
  const notes = Array.isArray(idx.notes) ? idx.notes : []
  const items = notes.map((n) => ({
    id: String(n.id || ''),
    title: String(n.title || '（无标题）'),
    tags: Array.isArray(n.tags) ? n.tags.slice(0, 8).map(String) : [],
    chars: Number(n.chars) || 0,
    updatedAt: Number(n.updatedAt) || 0,
    createdAt: Number(n.createdAt) || 0
  })).filter((n) => n.id).sort((a, b) => b.updatedAt - a.updatedAt)
  const totalChars = items.reduce((s, n) => s + n.chars, 0)
  return { ok: true, dir: DIR, count: items.length, totalChars, items }
}

export function readNote(id) {
  const wanted = String(id || '').trim()
  if (!wanted) return { ok: false, message: '缺少笔记 id' }
  const idx = readIndex()
  const note = (Array.isArray(idx.notes) ? idx.notes : []).find((n) => String(n.id) === wanted)
  if (!note) return { ok: false, message: '这篇笔记不在索引里（可能刚被删）' }
  const file = path.join(DIR, 'notes', path.basename(String(note.file || '')))
  if (!file.startsWith(path.join(DIR, 'notes') + path.sep)) return { ok: false, message: '笔记路径不合法' }
  let body = ''
  try { body = fs.readFileSync(file, 'utf8') } catch { return { ok: false, message: '笔记正文读不到：' + file } }
  return {
    ok: true,
    note: {
      id: String(note.id || ''),
      title: String(note.title || '（无标题）'),
      tags: Array.isArray(note.tags) ? note.tags.map(String) : [],
      chars: Number(note.chars) || body.length,
      createdAt: Number(note.createdAt) || 0,
      updatedAt: Number(note.updatedAt) || 0,
      body
    }
  }
}
