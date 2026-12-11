// 2026-12-10 S2-1：配置解析失败必须失败闭合，不能静默回退成「全部自动化全开」。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const lib = path.join(here, '..', 'plugins', 'stellar', 'tools', 'lib', 'config.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-config-failsafe-'))
const cfg = path.join(tmp, 'bili.config.json')
process.env.STELLAR_BILI_CONFIG = cfg
process.env.DSH_HOME = path.join(tmp, 'dsh')
process.env.STELLAR_NO_MODE_LIMITS = '1'

const { config, configHealth, DEFAULTS } = await import(pathToFileURL(lib).href + '?t=' + Date.now())
const checks = []
const check = (name, fn) => { fn(); checks.push(name) }

fs.writeFileSync(cfg, '{"interact": {"enabled": true}, broken')
check('坏 JSON：health 报 CONFIG_PARSE_FAILED 且带 hint', () => {
  const h = configHealth()
  assert.equal(h.ok, false)
  assert.equal(h.code, 'CONFIG_PARSE_FAILED')
  assert.ok(h.error.length > 0)
  assert.ok(h.hint.length > 0)
})
check('坏 JSON：config() 进保护模式，自动行为全部关闭', () => {
  const c = config()
  assert.equal(c.__configFailsafe, true)
  assert.equal(c.__configCode, 'CONFIG_PARSE_FAILED')
  assert.equal(c.interact.enabled, false)
  assert.equal(c.night.enabled, false)
  assert.equal(c.qzone.enabled, false)
  assert.equal(c.qzone.watch, false)
  assert.equal(c.dynamics.enabled, false)
  assert.equal(c.listen.comment, false)
  assert.equal(c.listen.dm, false)
  assert.equal(c.town.enabled, false)
  assert.equal(c.town.turns.wake, false)
  assert.equal(c.share.enabled, false)
})
check('顶层不是对象：CONFIG_NOT_OBJECT + 仍保护', () => {
  fs.writeFileSync(cfg, '[]')
  assert.equal(configHealth().code, 'CONFIG_NOT_OBJECT')
  const c = config()
  assert.equal(c.__configFailsafe, true)
  assert.equal(c.interact.enabled, false)
})
check('修好文件：health 变绿，配置恢复为用户值', () => {
  fs.writeFileSync(cfg, JSON.stringify({ interact: { enabled: false }, night: { enabled: true } }))
  const h = configHealth()
  assert.equal(h.ok, true)
  const c = config()
  assert.equal(c.__configFailsafe, false)
  assert.equal(c.__configCode, '')
  assert.equal(c.interact.enabled, false)   // 用户显式关
  assert.equal(c.night.enabled, true)       // 用户显式开
  assert.equal(c.qzone.enabled, DEFAULTS.qzone.enabled)
})
check('删掉文件：视为没有用户配置，用默认值而不是保护模式', () => {
  fs.rmSync(cfg)
  const h = configHealth()
  assert.equal(h.ok, true)
  assert.equal(h.exists, false)
  const c = config()
  assert.equal(c.__configFailsafe, false)
  assert.equal(c.interact.enabled, DEFAULTS.interact.enabled)
})
check('保护模式字段会传播到调用方（不靠注释约定）', () => {
  fs.writeFileSync(cfg, '{oops')
  const c = config()
  assert.equal(c.__configHint.length > 0, true)
  assert.equal(c.__configFile, cfg)
})
check('静态：config() 读取前先问 configHealth，且保护模式常量存在', () => {
  const src = fs.readFileSync(lib, 'utf8')
  assert.ok(src.includes('const FAILSAFE = merge(DEFAULTS'))
  assert.ok(/const health = configHealth\(\)/.test(src))
  assert.ok(src.indexOf('FAILSAFE') < src.indexOf('let cache = null') || src.indexOf('const FAILSAFE') > 0)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log('config failsafe: ' + checks.length + ' checks passed')
for (const c of checks) console.log('  ✓ ' + c)
