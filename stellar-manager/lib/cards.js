// 面板卡片清单（P2）：把内置卡片与扩展注册的卡片交给前端统一挂载。
//
// 为什么要有清单：
//   · 扩展在插件进程里注册卡片，面板是另一个进程，不能直接读内存；
//   · 前端每次刷新都照这份清单走，扩展停用后卡片自然消失；
//   · 内置卡也可以标 data-card-module，由前端动态 import（先迁心情、任务、自动联网三张）。
import fs from 'node:fs'
import path from 'node:path'
import { PANEL_ROOT, SURF } from './paths.js'

const TABS = new Set(['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer'])
const DEFAULT_HTML = path.join(PANEL_ROOT, 'public', 'index.html')
const DEFAULT_REGISTRY = path.join(SURF, 'extensions', 'registry.json')
const MAX_EXTENSION_CARDS = 50
const MAX_CARD_HTML = 200_000

function attrs(text) {
  const out = {}
  const re = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g
  let m
  while ((m = re.exec(String(text ?? '')))) out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? ''
  return out
}

function textOf(html) {
  return String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function sanitizeExtensionHtml(html) {
  let out = String(html ?? '')
  if (out.length > MAX_CARD_HTML) out = out.slice(0, MAX_CARD_HTML)
  out = out.replace(/<\s*(script|iframe|object|embed|link|meta|base|form|style)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  out = out.replace(/<\s*(script|iframe|object|embed|link|meta|base|form|style)\b[^>]*\/?>/gi, '')
  out = out.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  out = out.replace(/\s+srcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  out = out.replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
  return out
}

function builtinCards(htmlFile) {
  let html = ''
  try { html = fs.readFileSync(htmlFile, 'utf8') } catch { return [] }
  const cards = []
  const re = /<section\b([^>]*)>([\s\S]*?)<\/section>/gi
  let m
  let index = 0
  while ((m = re.exec(html))) {
    const a = attrs(m[1])
    if (!String(a.class || '').split(/\s+/).includes('card')) continue
    const id = String(a.id || '').trim()
    if (!id) continue
    const tab = String(a['data-tab'] || 'overview').trim()
    if (!TABS.has(tab)) continue
    const titleMatch = m[2].match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)
    const card = {
      id,
      title: textOf(titleMatch ? titleMatch[1] : id).slice(0, 120) || id,
      tab,
      order: index++,
      source: 'builtin',
    }
    const module = String(a['data-card-module'] || '').trim()
    if (module) card.module = module
    cards.push(card)
  }
  return cards
}

function extensionCards(registryFile) {
  let raw = null
  try { raw = JSON.parse(fs.readFileSync(registryFile, 'utf8')) } catch (error) {
    return { cards: [], error: error?.code === 'ENOENT' ? '' : ('扩展注册表读不出来：' + (error?.message ?? error)) }
  }
  const list = Array.isArray(raw?.cards) ? raw.cards : []
  if (list.length > MAX_EXTENSION_CARDS) return { cards: [], error: '扩展卡片超过 ' + MAX_EXTENSION_CARDS + ' 张' }
  const cards = []
  const seen = new Set()
  for (const item of list) {
    const id = String(item?.id || '').trim()
    const extId = String(item?.extId || '').trim()
    if (!/^ext_[a-z][a-z0-9_-]{1,31}_[a-z][a-z0-9_-]{0,31}$/.test(id)) continue
    if (!/^[a-z][a-z0-9_-]{1,31}$/.test(extId)) continue
    if (seen.has(id)) continue
    const tab = String(item?.tab || 'settings').trim()
    if (!TABS.has(tab)) continue
    seen.add(id)
    cards.push({
      id,
      extId,
      title: String(item?.title || id).slice(0, 120),
      tab,
      order: Number.isFinite(Number(item?.order)) ? Number(item.order) : 500,
      source: 'extension',
      html: sanitizeExtensionHtml(item?.html ?? ''),
    })
  }
  cards.sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id))
  return { cards, error: '' }
}

export function buildCardsManifest({ htmlFile = DEFAULT_HTML, registryFile = DEFAULT_REGISTRY } = {}) {
  const builtins = builtinCards(htmlFile)
  const ext = extensionCards(registryFile)
  return {
    ok: true,
    cards: [...builtins, ...ext.cards],
    builtinCount: builtins.length,
    extensionCount: ext.cards.length,
    registryError: ext.error || '',
    updatedAt: Date.now(),
  }
}
