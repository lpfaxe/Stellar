/**
 * 控制台「版本」卡的当前版本来源（2026-12-10）：
 * 钉住 package.json → version.json → .installed-meta.json 的退让顺序，
 * 防止某天只认 package.json 又让版本卡显示「—」或旧版本。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import('file://' + path.join(ROOT, '..', 'stellar-manager', 'lib', 'update-check.js').replace(/\\/g, '/'))
const { readCurrentVersion } = mod

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-ver-src-'))
let failures = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('✅ ' + label)
  else { failures += 1; console.error('❌ ' + label + ' ' + extra) }
}

function dirWith(name, files) {
  const dir = path.join(base, name)
  fs.mkdirSync(dir, { recursive: true })
  for (const [file, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), typeof body === 'string' ? body : JSON.stringify(body))
  return dir
}

try {
  {
    const dir = dirWith('pkg', { 'package.json': { name: 'stellar', version: '1.5.2' }, 'version.json': { version: '9.9.9' } })
    const r = readCurrentVersion(dir)
    ok(r.version === '1.5.2', 'package.json 优先', JSON.stringify(r))
    ok(r.source === 'package.json', '来源标 package.json', String(r.source))
  }
  {
    const dir = dirWith('verjson', { 'version.json': { version: 'v1.5.3' } })
    const r = readCurrentVersion(dir)
    ok(r.version === '1.5.3', '没有 package.json 时读 version.json，并去掉 v 前缀', JSON.stringify(r))
  }
  {
    const dir = dirWith('meta', { '.installed-meta.json': { version: '1.4.9', sha: 'deadbeef' } })
    const r = readCurrentVersion(dir)
    ok(r.version === '1.4.9', '再退到 .installed-meta.json', JSON.stringify(r))
  }
  {
    const dir = dirWith('broken', { 'package.json': '{ not json', 'version.json': { version: '1.6.0' } })
    const r = readCurrentVersion(dir)
    ok(r.version === '1.6.0', 'package.json 坏了继续看 version.json', JSON.stringify(r))
  }
  {
    const dir = dirWith('empty', {})
    const r = readCurrentVersion(dir)
    ok(r.version === '', '三个来源都没有 → 空（界面显示 —）', JSON.stringify(r))
  }
  {
    const dir = dirWith('blank', { 'package.json': { name: 'stellar', version: '   ' }, 'version.json': { version: '1.6.1' } })
    const r = readCurrentVersion(dir)
    ok(r.version === '1.6.1', '版本字段是空白时也继续退', JSON.stringify(r))
  }
  {
    const r = readCurrentVersion(ROOT)
    ok(/^\d+\.\d+\.\d+/.test(r.version), '本仓库 package.json 能读出 x.y.z', JSON.stringify(r))
  }
} finally {
  try { fs.rmSync(base, { recursive: true, force: true }) } catch {}
}

if (failures) { console.error('\n' + failures + ' 项失败'); process.exit(1) }
console.log('\n版本来源契约通过')