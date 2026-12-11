// 联网搜索（MCP `web_search` 的实现）。
//
// 设计目标：**优先复用宿主已有的联网搜索能力**，而不是自己抓 Bing 的搜索结果页。
//
// 2026-12-10 起 provider 顺序是 **DeepSeek 搜索接口 → AnySearch → DeepSeek 模型轮次 → Bing**：
// 依据是 10 道实测题（5 道时效题 + 5 道「现在的状态」难题，答案都用官方源独立核对过）：
// DeepSeek 搜索接口（`POST https://api.deepseek.com/v1/tools/search`）5/5 命中、平均 0.44s，
// 摘要里常常直接就是答案句；同样 5 题 AnySearch 只中 2/5、平均 1.5s。所以把它放第一位。
// AnySearch 留作第一兜底：另一套索引，DeepSeek 接口限流/挂掉时还能出结果
// （没有 key 时走它自己的匿名额度，有 `ANYSEARCH_API_KEY` 就带 Bearer）。
//
// DSH 的 `web_search` 工具背后是 `@deepseek-ai/dsh-web-search-deepseek`：
// 向 DeepSeek 的 Anthropic 兼容 Messages 端点发一次带 `web_search_20250305`
// 服务端工具的请求，从 `web_search_tool_result` 里取结构化结果。本模块照同一
// 端点/模型/工具参数实现一份最小客户端，于是 QQ 里的 AI 和 DSH 里的 AI 拿到的是
// **同一路搜索结果**；搜索词只发给 DeepSeek（也就是本来就在处理这段对话的同一家），
// 不再把群聊里提炼出来的词发给 Bing。
//
// 凭据解析顺序与 DSH 一致：
//   1. config.json 的 `webSearch.apiKey`（不推荐，明文）
//   2. 环境变量 `DEEPSEEK_API_KEY`（可用 `webSearch.apiKeyEnv` 改）
//   3. DSH 的 `$DSH_HOME/.credentials.yaml` → `refs.<ref>`（DSH 的 Models 页写入的 key）
// 都没有时：回退 Bing（`cn.bing.com` 的 RSS，失败再退回 HTML），保证"永远有一个能用的搜索"。
//
// 安全边界：
// - API key 只发往**校验过**的 HTTPS 端点：必须是 https、必须解析到公网地址
//   （防止把 key 发到 localhost/内网），且禁止跟随重定向（`redirect: error`）。
// - key 永远不写日志、不进错误信息、不进返回结果。
// - 响应体有大小上限；请求有总超时；查询词在 MCP 层已清洗。
// - Bing 走 safe-fetch（SSRF 防护 + 多地址故障切换）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { URL } from 'node:url';
import YAML from 'js-yaml';
import { resolveSafeAddresses, safeFetch } from './safe-fetch.js';

const DEFAULT_BASE_URL = 'https://api.deepseek.com/anthropic/v1';
const DEFAULT_MODEL = 'deepseek-v4-flash';
const DEFAULT_API_VERSION = '2023-06-01';
const DEFAULT_API_KEY_ENV = 'DEEPSEEK_API_KEY';
const DEFAULT_ACCOUNT_CREDENTIAL = 'deepseek-account-platform/default';
const DEFAULT_API_SEARCH_URL = 'https://api.deepseek.com/v1/tools';
const DEFAULT_ANYSEARCH_BASE_URL = 'https://api.anysearch.com';
const DEFAULT_ANYSEARCH_KEY_ENV = 'ANYSEARCH_API_KEY';
const DEFAULT_TIMEOUT_MS = 35000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 64;
// Anthropic 兼容响应里文本块/结果块都可能有；这里只要结构化结果。
const SEARCH_TOOL_TYPE = 'web_search_20250305';

const defaultConfig = Object.freeze({
  provider: 'auto',
  apiKey: '',
  apiKeyEnv: DEFAULT_API_KEY_ENV,
  baseURL: '',
  apiSearchURL: '',
  anysearchBaseURL: '',
  anysearchApiKey: '',
  anysearchApiKeyEnv: DEFAULT_ANYSEARCH_KEY_ENV,
  model: DEFAULT_MODEL,
  maxUses: 5,
  maxTokens: 4096,
  maxResults: 8,
  timeoutMs: DEFAULT_TIMEOUT_MS
});

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** 读取 config.json 里的 webSearch 段（不存在就用默认值）。 */
export function loadSearchConfig(root) {
  let file = {};
  try {
    const text = fs.readFileSync(path.join(root, 'config.json'), 'utf8');
    file = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
  const raw = file?.webSearch && typeof file.webSearch === 'object' && !Array.isArray(file.webSearch) ? file.webSearch : {};
  const provider = ['anysearch', 'deepseek-api', 'deepseek', 'bing'].includes(raw.provider) ? raw.provider : 'auto';
  return {
    ...defaultConfig,
    provider,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    apiKeyEnv: typeof raw.apiKeyEnv === 'string' && raw.apiKeyEnv.trim() ? raw.apiKeyEnv.trim() : DEFAULT_API_KEY_ENV,
    baseURL: typeof raw.baseURL === 'string' ? raw.baseURL.trim().replace(/\/+$/, '') : '',
    apiSearchURL: typeof raw.apiSearchURL === 'string' ? raw.apiSearchURL.trim().replace(/\/+$/, '') : '',
    anysearchBaseURL: typeof raw.anysearchBaseURL === 'string' ? raw.anysearchBaseURL.trim().replace(/\/+$/, '') : '',
    anysearchApiKey: typeof raw.anysearchApiKey === 'string' ? raw.anysearchApiKey.trim() : '',
    anysearchApiKeyEnv: typeof raw.anysearchApiKeyEnv === 'string' && raw.anysearchApiKeyEnv.trim()
      ? raw.anysearchApiKeyEnv.trim()
      : DEFAULT_ANYSEARCH_KEY_ENV,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : DEFAULT_MODEL,
    maxUses: num(raw.maxUses, defaultConfig.maxUses, 1, 5),
    maxTokens: num(raw.maxTokens, defaultConfig.maxTokens, 256, 8192),
    maxResults: num(raw.maxResults, defaultConfig.maxResults, 1, 20),
    timeoutMs: num(raw.timeoutMs, defaultConfig.timeoutMs, 5000, 120000)
  };
}

/** DSH home：与 dsh-client 的判定保持一致（`DSH_HOME` 优先）。 */
export function resolveDshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

/**
 * 从 DSH 的凭据文件里取 key。
 * 旧结构：`refs: { <名称>: <明文值> }`；
 * DSH 0.2.x：`records: { <id>: { kind, payload: { token } } }`。
 * 只看指定名字，绝不遍历其它凭据。
 */
export function readDshCredential(ref) {
  const name = String(ref ?? '').trim();
  if (!name) return '';
  try {
    const doc = YAML.load(fs.readFileSync(path.join(resolveDshHome(), '.credentials.yaml'), 'utf8'));
    const legacy = doc?.refs?.[name];
    if (typeof legacy === 'string' && legacy.trim()) return legacy.trim();
    const token = doc?.records?.[name]?.payload?.token;
    return typeof token === 'string' ? token.trim() : '';
  } catch {
    return '';
  }
}

/** 解析搜索用的 DeepSeek key；返回 { key, source } —— key 只在这里出现，不落日志。 */
export function resolveSearchApiKey(config) {
  const literal = String(config?.apiKey ?? '').trim();
  if (literal) return { key: literal, source: 'config' };
  const envName = String(config?.apiKeyEnv || DEFAULT_API_KEY_ENV);
  const fromEnv = String(process.env[envName] ?? '').trim();
  if (fromEnv) return { key: fromEnv, source: 'env' };
  const fromDsh = readDshCredential(envName);
  if (fromDsh) {
    return { key: fromDsh, source: envName === DEFAULT_ACCOUNT_CREDENTIAL ? 'dsh-account-credential' : 'dsh-credentials' };
  }
  const fromAccount = readDshCredential(DEFAULT_ACCOUNT_CREDENTIAL);
  if (fromAccount) return { key: fromAccount, source: 'dsh-account-credential' };
  return { key: '', source: 'none' };
}

function normalizeSearchUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!/^https?:\/\//i.test(s)) return '';
  // DeepSeek 的结果 URL 会带 `#1` 这类"第几条"的锚点（不是页面真实片段），去掉更干净；
  // 但真实的 `#section` 也可能有意义，所以只去纯数字锚点。
  const cleaned = s.replace(/#\d+$/, '');
  try {
    const url = new URL(cleaned);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    if (url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

/** 把 Anthropic Messages 响应映射成统一结果（参照 dsh-web-search-deepseek 的实现）。 */
export function mapDeepSeekResponse(response, maxResults = 8) {
  const blocks = Array.isArray(response?.content) ? response.content : [];
  const resultBlocks = blocks.filter((block) => block?.type === 'web_search_tool_result');
  if (!resultBlocks.length) {
    throw Object.assign(new Error('DeepSeek 没有返回 web_search_tool_result（可能未触发联网搜索）'), { code: 'NO_RESULT_BLOCK' });
  }
  const snippets = new Map();
  for (const block of blocks) {
    if (block?.type !== 'text') continue;
    for (const cite of block.citations ?? []) {
      const url = normalizeSearchUrl(cite?.url);
      if (!url || snippets.has(url)) continue;
      const text = String(cite?.cited_text ?? '').trim();
      if (text) snippets.set(url, text);
    }
  }
  const seen = new Set();
  const results = [];
  for (const block of resultBlocks) {
    for (const item of block?.content ?? []) {
      if (item?.type !== 'web_search_result') continue;
      const url = normalizeSearchUrl(item.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const title = String(item.title ?? '').trim().slice(0, 200);
      const snippet = String(snippets.get(url) ?? '').trim().slice(0, 500);
      results.push({
        title,
        url,
        ...(snippet ? { snippet } : {}),
        ...(item.page_age ? { publishedAt: String(item.page_age).slice(0, 40) } : {})
      });
      if (results.length >= maxResults) return results;
    }
  }
  return results;
}

/** 校验搜索端点：https + 公网地址。返回 { url, addresses }。 */
async function validateSearchEndpoint(baseURL) {
  let url;
  try {
    url = new URL(String(baseURL ?? '').trim());
  } catch {
    throw new Error('webSearch.baseURL 无效');
  }
  if (url.protocol !== 'https:') throw new Error('webSearch.baseURL 必须是 https（API key 只能发给加密端点）');
  if (url.username || url.password) throw new Error('webSearch.baseURL 不能包含凭据');
  const addresses = await resolveSafeAddresses(url.hostname);
  return { url, addresses };
}

/** 账号平台 token 只能发给 DeepSeek 官方域名，不能被 baseURL 配置带去别处。 */
export function assertAccountEndpoint(baseURL) {
  let url;
  try {
    url = new URL(String(baseURL ?? '').trim());
  } catch {
    throw Object.assign(new Error('账号凭据的搜索端点无效'), { code: 'UNSAFE_ENDPOINT' });
  }
  if (url.protocol !== 'https:' || url.hostname !== 'api.deepseek.com' || url.port !== '') {
    throw Object.assign(
      new Error('账号凭据只能发往 https://api.deepseek.com，拒绝自定义搜索端点'),
      { code: 'UNSAFE_ENDPOINT' },
    );
  }
}

/**
 * 向搜索端点 POST JSON（单个已校验地址）。
 * 不复用 safeFetch（它只做 GET）：这里需要 POST、禁止重定向，并把 key 只交给校验过的地址。
 * 网络层失败（连接/超时/中断）由 postJson() 换地址重试；HTTP 状态是结果，不在这里重试。
 */
function postJsonOnce(url, address, { headers, body, timeoutMs, maxBytes = MAX_RESPONSE_BYTES }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let req;
    let response;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      const error = new Error(`联网搜索请求超时（${Math.round(timeoutMs / 1000)}s）`);
      finish(error);
      req?.destroy(error);
      response?.destroy();
    }, timeoutMs);
    try {
      req = https.request({
        hostname: address,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          ...headers,
          host: url.host,
          'content-length': Buffer.byteLength(body)
        },
        // 证书校验用真实域名（SNI/Host 与站点一致），连接目标才是固定 IP。
        servername: url.hostname,
        rejectUnauthorized: true,
        timeout: timeoutMs
      }, (res) => {
        response = res;
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          finish(new Error(`联网搜索端点返回重定向（HTTP ${status}），已拒绝跟随`));
          res.destroy();
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          if (settled) return;
          size += chunk.length;
          if (size > maxBytes) {
            finish(new Error('联网搜索响应体过大，已中止'));
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', (error) => finish(error));
        res.on('aborted', () => finish(new Error('联网搜索响应中断')));
        res.on('close', () => { if (!res.complete) finish(new Error('联网搜索响应中断')); });
        res.on('end', () => {
          if (settled) return;
          const text = Buffer.concat(chunks).toString('utf8');
          finish(null, { status, text });
        });
      });
      req.on('timeout', () => {
        const error = new Error(`联网搜索请求超时（${Math.round(timeoutMs / 1000)}s）`);
        finish(error);
        req.destroy(error);
        response?.destroy();
      });
      req.on('error', (error) => finish(error));
      req.end(body);
    } catch (error) {
      finish(error);
      req?.destroy();
    }
  });
}

/** 依次尝试前两个已校验地址（同一失败形态：DNS 先给 IPv6、本机没有 IPv6 出口）。 */
async function postJson(url, addresses, options) {
  const list = (Array.isArray(addresses) ? addresses : [addresses]).filter(Boolean);
  if (!list.length) throw new Error('没有任何可用地址');
  const deadline = Date.now() + options.timeoutMs;
  const attempts = Math.min(list.length, 2);
  let lastError = null;
  for (let i = 0; i < attempts; i += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 500) break;
    const budget = attempts === 1 ? options.timeoutMs : Math.min(remaining, Math.ceil(options.timeoutMs / 2));
    try {
      return await postJsonOnce(url, list[i], { ...options, timeoutMs: budget });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('联网搜索请求失败');
}

/** Map /v1/tools/search results into the shared webSearch result shape. */
export function mapApiSearchResponse(payload, maxResults = 10) {
  const items = Array.isArray(payload?.results) ? payload.results : [];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const url = normalizeSearchUrl(item?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = String(item?.title ?? '').trim().slice(0, 200) || url;
    const snippet = String(item?.summary ?? item?.snippet ?? '').trim().slice(0, 500);
    out.push({ title, url, ...(snippet ? { snippet } : {}) });
    if (out.length >= maxResults) break;
  }
  return out;
}

/**
 * AnySearch 的 key：config > env > DSH 凭据；**都没有就用匿名额度**（key 为空不算错误）。
 * 匿名是 AnySearch 官方支持的用法（plugin 的 client 里 resolveApiKey 返回 undefined 即匿名）。
 */
export function resolveAnySearchKey(config) {
  const literal = String(config?.anysearchApiKey ?? '').trim();
  if (literal) return { key: literal, source: 'config' };
  const envName = String(config?.anysearchApiKeyEnv || DEFAULT_ANYSEARCH_KEY_ENV);
  const fromEnv = String(process.env[envName] ?? '').trim();
  if (fromEnv) return { key: fromEnv, source: 'env' };
  const fromDsh = readDshCredential(envName);
  if (fromDsh) return { key: fromDsh, source: 'dsh-credentials' };
  return { key: '', source: 'anonymous' };
}

/** AnySearch 的 `data.results[]` → 统一的 {title,url,snippet}（snippet 缺失时用 content 开头）。 */
export function mapAnySearchResponse(payload, maxResults = 8) {
  const items = Array.isArray(payload?.data?.results) ? payload.data.results : [];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const url = normalizeSearchUrl(item?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = String(item?.title ?? '').trim().slice(0, 200) || url;
    const rawSnippet = String(item?.snippet ?? '').trim() || String(item?.content ?? '').trim();
    const snippet = rawSnippet.slice(0, 500);
    out.push({ title, url, ...(snippet ? { snippet } : {}) });
    if (out.length >= maxResults) break;
  }
  return out;
}

/**
 * AnySearch 搜索（https://api.anysearch.com/v1/search）：一次 POST，返回结构化条目。
 * 端点同样要求 https + 公网地址（自定义 baseURL 不能把请求带到内网）；
 * 没有 key 时不发 authorization，走它的匿名额度。
 */
export async function anysearchSearch(query, config = defaultConfig) {
  const { key } = resolveAnySearchKey(config);
  const baseURL = config.anysearchBaseURL || process.env.ANYSEARCH_BASE_URL || DEFAULT_ANYSEARCH_BASE_URL;
  const { url, addresses } = await validateSearchEndpoint(baseURL);
  const endpoint = new URL(`${url.toString().replace(/\/+$/, '')}/v1/search`);
  const body = JSON.stringify({ query, max_results: Math.min(50, config.maxResults || 8) });
  const response = await postJson(endpoint, addresses, {
    headers: {
      ...(key ? { authorization: `Bearer ${key}` } : {}),
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': 'stellar-web-search/1.0.0',
    },
    body,
    timeoutMs: config.timeoutMs || DEFAULT_TIMEOUT_MS,
  });
  if (response.status < 200 || response.status >= 300) {
    let detail = '';
    try {
      const parsed = JSON.parse(response.text);
      const message = typeof parsed?.message === 'string' ? parsed.message : parsed?.error?.message;
      if (typeof message === 'string') detail = message.slice(0, 200);
    } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    throw new Error(`AnySearch HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(response.text);
  } catch {
    throw Object.assign(new Error('AnySearch 返回了非 JSON 响应'), { code: 'BAD_JSON' });
  }
  if (parsed?.code !== undefined && parsed.code !== 0) {
    throw new Error(`AnySearch 返回错误 ${parsed.code}：${String(parsed.message ?? '').slice(0, 200)}`);
  }
  return mapAnySearchResponse(parsed, config.maxResults || 8);
}

/**
 * DeepSeek Search API 直连：一次 HTTP，不再走模型轮次。
 * 账号平台 token 只允许发 api.deepseek.com；API key 才允许自定义 endpoint。
 */
export async function deepseekApiSearch(query, config = defaultConfig) {
  const { key, source } = resolveSearchApiKey(config);
  if (!key) {
    throw Object.assign(new Error('没有可用的 DeepSeek 凭据'), { code: 'NO_KEY' });
  }
  const baseURL = config.apiSearchURL || process.env.DEEPSEEK_SEARCH_API_BASE_URL || DEFAULT_API_SEARCH_URL;
  if (source === 'dsh-account-credential') assertAccountEndpoint(baseURL);
  const { url, addresses } = await validateSearchEndpoint(baseURL);
  const endpoint = new URL(`${url.toString().replace(/\/+$/, '')}/search`);
  const body = JSON.stringify({ query, count: Math.min(50, config.maxResults || 10) });
  const response = await postJson(endpoint, addresses, {
    headers: {
      ...(source === 'dsh-account-credential'
        ? { 'x-dsh-auth-token': key }
        : { authorization: `Bearer ${key}` }),
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': 'qq-bridge-web-search/0.2.0',
    },
    body,
    timeoutMs: config.timeoutMs || DEFAULT_TIMEOUT_MS,
  });
  if (response.status < 200 || response.status >= 300) {
    let detail = '';
    try {
      const parsed = JSON.parse(response.text);
      const message = typeof parsed?.error === 'string' ? parsed.error : parsed?.error?.message ?? parsed?.message;
      if (typeof message === 'string') detail = message.slice(0, 200);
    } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    throw new Error(`DeepSeek Search API HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(response.text);
  } catch {
    throw Object.assign(new Error('DeepSeek Search API 返回了非 JSON 响应'), { code: 'BAD_JSON' });
  }
  return mapApiSearchResponse(parsed, config.maxResults || 10);
}

/** DeepSeek 原生联网搜索。失败时抛出带稳定 code 的错误，由调用方决定是否回退。 */
export async function deepseekSearch(query, config = defaultConfig) {
  const { key, source } = resolveSearchApiKey(config);
  if (!key) {
    throw Object.assign(new Error('没有可用的 DeepSeek API key'), { code: 'NO_KEY' });
  }
  const baseURL = config.baseURL || process.env.DEEPSEEK_SEARCH_BASE_URL || DEFAULT_BASE_URL;
  if (source === 'dsh-account-credential') assertAccountEndpoint(baseURL);
  const { url, addresses } = await validateSearchEndpoint(baseURL);
  const endpoint = new URL(`${url.toString().replace(/\/+$/, '')}/messages`);
  const body = JSON.stringify({
    model: config.model || DEFAULT_MODEL,
    max_tokens: config.maxTokens || defaultConfig.maxTokens,
    messages: [{
      role: 'user',
      content: [{ type: 'text', text: `Perform a web search for the query: ${query}` }]
    }],
    tools: [{
      type: SEARCH_TOOL_TYPE,
      name: 'web_search',
      max_uses: config.maxUses || defaultConfig.maxUses
    }]
  });
  const response = await postJson(endpoint, addresses, {
    headers: {
      ...(source === 'dsh-account-credential'
        ? { 'x-dsh-auth-token': key }
        : { 'x-api-key': key, authorization: `Bearer ${key}` }),
      'anthropic-version': DEFAULT_API_VERSION,
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': 'qq-bridge-web-search/0.2.0'
    },
    body,
    timeoutMs: config.timeoutMs || DEFAULT_TIMEOUT_MS
  });
  if (response.status < 200 || response.status >= 300) {
    // 只回显 HTTP 状态与主体里的简短错误，绝不拼接请求头（里面是 key）。
    let detail = '';
    try {
      const parsed = JSON.parse(response.text);
      const message = typeof parsed?.error === 'string' ? parsed.error : parsed?.error?.message ?? parsed?.message;
      if (typeof message === 'string') detail = message.slice(0, 200);
    } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    throw Object.assign(
      new Error(`DeepSeek 搜索接口 HTTP ${response.status}${detail ? `：${detail}` : ''}`),
      { code: 'HTTP_ERROR', status: response.status }
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(response.text);
  } catch {
    throw Object.assign(new Error('DeepSeek 搜索接口返回了无法解析的响应'), { code: 'BAD_BODY' });
  }
  return mapDeepSeekResponse(parsed, config.maxResults || defaultConfig.maxResults);
}

function decodeEntities(text) {
  return String(text ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickTag(block, tag) {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(block);
  return match ? decodeEntities(match[1]) : '';
}

/** Bing 的 RSS 结果（比 HTML 页面稳定：没有 JS、结构固定）。 */
export function parseBingRss(xml, maxResults = 8) {
  const results = [];
  const seen = new Set();
  for (const match of String(xml ?? '').matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const url = normalizeSearchUrl(pickTag(block, 'link'));
    if (!url || seen.has(url)) continue;
    const title = pickTag(block, 'title').slice(0, 200);
    const snippet = pickTag(block, 'description').slice(0, 500);
    seen.add(url);
    results.push({ title: title || url, url, ...(snippet ? { snippet } : {}) });
    if (results.length >= maxResults) break;
  }
  return results;
}

/** Bing 的 HTML 结果页（RSS 不可用时的兜底，保持旧实现的解析口径）。 */
export function parseBingHtml(html, maxResults = 8) {
  const results = [];
  const seen = new Set();
  const blocks = String(html ?? '').split('<li class="b_algo"').slice(1);
  for (const block of blocks) {
    const hrefMatch = block.match(/<a[^>]+href="(https?:\/\/[^"]+)"/i);
    if (!hrefMatch) continue;
    const url = normalizeSearchUrl(decodeEntities(hrefMatch[1]));
    if (!url || seen.has(url)) continue;
    const titleMatch = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const title = titleMatch ? decodeEntities(titleMatch[1]).slice(0, 200) : '';
    const snippetMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const snippet = snippetMatch ? decodeEntities(snippetMatch[1]).slice(0, 500) : '';
    seen.add(url);
    results.push({ title: title || url, url, ...(snippet ? { snippet } : {}) });
    if (results.length >= maxResults) break;
  }
  return results;
}

/** Bing 搜索（RSS 优先，HTML 兜底）。 */
export async function bingSearch(query, config = defaultConfig) {
  const maxResults = config.maxResults || defaultConfig.maxResults;
  const rss = new URL('https://cn.bing.com/search');
  rss.searchParams.set('q', query);
  rss.searchParams.set('format', 'rss');
  rss.searchParams.set('count', String(Math.min(20, maxResults)));
  rss.searchParams.set('setlang', 'zh-hans');
  rss.searchParams.set('cc', 'CN');
  try {
    const res = await safeFetch(rss.toString(), 512000);
    if (res.statusCode >= 200 && res.statusCode < 300) {
      const results = parseBingRss(res.body, maxResults);
      if (results.length) return results;
    }
  } catch {}
  const html = new URL('https://cn.bing.com/search');
  html.searchParams.set('q', query);
  html.searchParams.set('count', String(Math.min(20, maxResults)));
  html.searchParams.set('setlang', 'zh-hans');
  html.searchParams.set('cc', 'CN');
  const res = await safeFetch(html.toString(), 512000);
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error(`Bing 搜索 HTTP ${res.statusCode}`);
  return parseBingHtml(res.body, maxResults);
}

/**
 * 把「问句」收成「检索词」：去客套前缀、去问句尾巴、标点压空格、相对时间换成绝对时间。
 * 为什么不直接原样搜：2026-12-10 用 17 道题实测，长问句会把关键词稀释掉——
 * 「截至 2026 年 12 月 现任日本首相是谁 上一任是谁」8 条结果里 0 条带答案，
 * 收成「截至 2026 年 12 月 现任日本首相 上一任」后第 2 条就中（命中率 15/17 → 16/17，
 * 平均耗时反而从 444ms 降到 405ms，因为检索词更短）。
 * 只做保守改写：英文/数字/引号里的实体一个都不动，改坏了也只是少几个词，不会把词弄错。
 */
export function normalizeQuery(input, now = new Date()) {
  const raw = String(input ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return '';
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const q = raw
    .replace(/^(请问|想问一下|想问下|我想知道|求问|麻烦问一下)[，,：:\s]*/u, '')
    .replace(/[？！。；，、（）【】「」“”]/gu, ' ')
    .replace(/(是谁|是什么|是哪天|有哪些|是第几卷|分别是|是哪个|叫什么名字)/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[?？!！。]+$/u, '')
    .replace(/[吗呢呀啊]+$/u, '')
    .trim()
    // 「本月」这种相对时间在索引里对不上：换成 2026年12月 才有结果。
    .replace(/本月|这个月/gu, `${y}年${m}月`)
    .replace(/今年/gu, `${y}年`)
    .replace(/去年/gu, `${y - 1}年`);
  return q.replace(/\s+/g, ' ').trim().slice(0, 100);
}

const cache = new Map(); // `${provider}|${query}` -> { at, value }

export function clearSearchCache() {
  cache.clear();
}

/**
 * 统一入口：按配置选择 provider；`auto` 是 DeepSeek 直连搜索接口 → AnySearch → 模型轮次 → Bing。
 * @returns {{query:string, provider:'anysearch'|'deepseek'|'deepseek-api'|'bing', results:object[], fallbackFrom?:string, note?:string}}
 */
export async function webSearch(query, options = {}) {
  // 先收成检索词再进缓存：同一句话的不同问法（带不带「请问」「？」）应该命中同一条缓存。
  const q = options.rawQuery === true ? String(query ?? '').trim() : normalizeQuery(query);
  if (!q) throw new Error('查询词为空');
  const config = { ...loadSearchConfig(options.root ?? process.cwd()), ...(options.config ?? {}) };
  const wanted = options.provider ?? config.provider;
  const cacheKey = `${wanted}|${q}|${config.maxResults}|${config.apiSearchURL ?? ''}|${config.anysearchBaseURL ?? ''}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  const attemptAnySearch = async () => {
    const results = await anysearchSearch(q, config);
    return { query: q, provider: 'anysearch', results };
  };
  const attemptApi = async () => {
    const results = await deepseekApiSearch(q, config);
    return { query: q, provider: 'deepseek-api', results };
  };
  const attemptDeepSeek = async () => {
    const results = await deepseekSearch(q, config);
    return { query: q, provider: 'deepseek', results };
  };
  const attemptBing = async () => {
    const results = await bingSearch(q, config);
    return { query: q, provider: 'bing', results };
  };

  const runners = {
    anysearch: { run: attemptAnySearch, reason: (e) => `AnySearch 不可用：${e?.message ?? e}` },
    'deepseek-api': {
      run: attemptApi,
      reason: (e) => (e?.code === 'NO_KEY' ? '未配置 DeepSeek 搜索凭据' : `DeepSeek Search API 不可用：${e?.message ?? e}`),
    },
    deepseek: {
      run: attemptDeepSeek,
      reason: (e) => (e?.code === 'NO_KEY' ? '未配置 DeepSeek 搜索凭据' : `DeepSeek 搜索不可用：${e?.message ?? e}`),
    },
    bing: { run: attemptBing, reason: (e) => `Bing 兜底也失败：${e?.message ?? e}` },
  };
  // auto：DeepSeek 直连搜索接口 → AnySearch → 模型轮次 → Bing；每一步失败原因都要带出来。
  // 第一位是 deepseek-api：2026-12-10 实测，5 道「当前状态」题（原神版本、丝之歌现价这种）
  // 全中且平均 0.44s，同题 AnySearch 只中 2 道、平均 1.5s。
  const order = wanted === 'auto' ? ['deepseek-api', 'anysearch', 'deepseek', 'bing'] : [wanted];
  const reasons = [];
  let value;
  let lastError;
  let lastEmpty = null; // 全空时仍要把「0 条」这件事交给调用方，不能变成抛错
  for (const name of order) {
    const step = runners[name];
    if (!step) throw new Error(`未知的搜索 provider：${name}`);
    try {
      value = await step.run();
      // auto：某一路「0 条」等于没搜到，继续下一路。只多花一次请求（且只在真的空手时），
      // 换的是不把空结果当答案交出去；显式 provider 仍按原样返回空 + note。
      if (order.length > 1 && Array.isArray(value.results) && value.results.length === 0) {
        reasons.push(`${name} 返回 0 条`);
        lastEmpty = value;
        value = null;
        continue;
      }
      break;
    } catch (error) {
      lastError = error;
      reasons.push(step.reason(error));
    }
  }
  // 显式指定 provider（order 只有一项）时把原始错误原样抛回去：调用方要能拿到
  // `code`（例如 NO_KEY），别包成一句人话把判据吃掉。
  if (!value && lastEmpty) value = lastEmpty; // 每一路都是 0 条：原样交回最后那一路的空结果（带 note）
  if (!value) throw order.length === 1 && lastError ? lastError : new Error(reasons.join('；') || '搜索失败');
  if (reasons.length) {
    // fallbackFrom 取「真正成功的那一路」之前最后一尝试过的源：早期版本用 reasons.length
    // 推位置，但 0 条也会记一条 reason，四路全空时会把 fallbackFrom 推成 bing（其实是 deepseek-api 自己空的）。
    const idx = order.indexOf(value.provider);
    const tried = idx > 0 ? order.slice(0, idx) : [];
    if (tried.length) {
      value = { ...value, fallbackFrom: tried[tried.length - 1], note: `${reasons.join('；')}，已回退 ${value.provider}` };
    } else {
      value = { ...value, note: reasons.join('；') };
    }
  }
  // 空结果必须显式说明：以前直接返回 `results: []`，模型分不清「真没搜到」和
  // 「搜索接口静默失效」，会一直换关键词重试（issue #17）。现在给出可操作的下一步。
  // ⚠️ 这段必须在 `cache.set` **之前**：note 走的是「新建对象」而不是原地改，
  // 而缓存里存的是**引用**。反过来写（先缓存、后加 note）时，5 分钟内的重复查询会命中
  // 那个没有 note 的旧对象 —— 恰好是模型最容易开始重试的场景（同一句 query 连着问）。
  if (Array.isArray(value.results) && value.results.length === 0) {
    value = { ...value, note: [value.note, '没有搜到结果（可换个说法/加限定词；仍为空就不要再重复搜索）'].filter(Boolean).join('；') };
  }
  cache.set(cacheKey, { at: Date.now(), value });
  if (cache.size > CACHE_MAX_ENTRIES) {
    for (const key of [...cache.keys()].slice(0, cache.size - CACHE_MAX_ENTRIES)) cache.delete(key);
  }
  return value;
}
