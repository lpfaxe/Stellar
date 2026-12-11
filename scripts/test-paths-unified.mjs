// 2026-12-10 S2-3：三处路径解析统一到 src/core/paths.js（src/dsh-paths.js 只留兼容）。
// 用一个子进程带临时 DSH_HOME / STELLAR_DATA_DIR，确认工具链和面板认的是同一份。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const statePaths = pathToFileURL(path.join(root, 'plugins', 'stellar', 'tools', 'lib', 'state-paths.mjs')).href
const managerPaths = pathToFileURL(path.join(root, '..', 'stellar-manager', 'lib', 'paths.js')).href
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-paths-'))
const home = path.join(dir, 'home')
const dsh = path.join(dir, 'custom-dsh')
const surf = path.join(dir, 'custom-surf')
fs.mkdirSync(home, { recursive: true })

const code = `
const sp = await import(${JSON.stringify(statePaths)})
const mg = await import(${JSON.stringify(managerPaths)})
console.log(JSON.stringify({
  tool: { HOME: sp.HOME, DSH_HOME: sp.DSH_HOME, STELLAR_DIR: sp.STELLAR_DIR },
  panel: { HOME: mg.HOME, DSH_HOME: mg.DSH_HOME, SURF: mg.SURF },
}))
`
try {
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, USERPROFILE: home, HOME: home, DSH_HOME: dsh, STELLAR_DATA_DIR: surf },
    encoding: 'utf8',
    timeout: 20000,
  })
  assert.equal(res.status, 0, '子进程失败：' + res.stderr)
  const got = JSON.parse(res.stdout.trim())
  assert.equal(got.tool.HOME, home)
  assert.equal(got.tool.DSH_HOME, dsh)
  assert.equal(got.tool.STELLAR_DIR, surf)
  assert.equal(got.panel.HOME, got.tool.HOME)
  assert.equal(got.panel.DSH_HOME, got.tool.DSH_HOME)
  assert.equal(got.panel.SURF, got.tool.STELLAR_DIR, '面板与工具链必须认同一份路径')
  assert.equal(got.tool.DSH_HOME.includes('custom-dsh'), true)

  // 源码层面也别再留第二份「USERPROFILE || HOME || '.'」的兜底。
  const files = [
    path.join(root, 'plugins', 'stellar', 'tools', 'lib', 'state-paths.mjs'),
    path.join(root, 'plugins', 'stellar', 'lib', 'paths.js'),
    path.join(root, '..', 'stellar-manager', 'lib', 'paths.js'),
  ]
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8')
    assert.equal(/process\.env\.USERPROFILE\s*\|\|/.test(src), false, f + ' 还在自己推 HOME')
    assert.match(src, /core\/paths\.js/, f + ' 没接统一路径模块')
  }
  console.log('paths-unified: all checks passed')
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
}
