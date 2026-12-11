// DeepSeek 官方 OCR（/v1/tools/ocr）客户端。
//
// 只做「文件 → 每页文字」，不做图像理解。默认不启用：tools/lib/ocr.mjs 和
// pdf/pages.mjs 仍先走 Windows 自带 OCR；只有 config.json 的 ocr.provider
// 设成 "deepseek"（强制官方）或 "auto"（本地失败后回退官方）才会把文件发出去。
//
// 官方接口约束（2026-12 文档）：
// - POST {baseURL}/tools/ocr，multipart 只允许 file 和 purpose 两个字段；
// - 单文件 100 MiB、1–1000 页，上传 120 秒、总处理 180 秒；
// - 响应 pages[].text 里带 <|ref|>…<|/ref|><|box|>[[x1,y1,x2,y2]]<|/box|>，
//   坐标按页宽高归一化到 0–1000；
// - pages[].finish_reason === "length" 表示这一页被截断。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSearchApiKey } from '../../../../src/web-search.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..', '..');
const DEFAULT_API_URL = 'https://api.deepseek.com/v1/tools/ocr';
const DEFAULT_KEY_ENV = 'DEEPSEEK_API_KEY';
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_PAGES = 1000;
const DEFAULT_TIMEOUT_MS = 190000;
const PROVIDERS = new Set(['local', 'auto', 'deepseek']);
const PURPOSES = new Set(['text_recognition', 'rich_layout_recognition']);

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function readRootConfig(root) {
  try {
    let text = fs.readFileSync(path.join(root, 'config.json'), 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/**
 * 读 OCR 配置。优先级：环境变量 STELLAR_OCR_PROVIDER > config.json 的 ocr 段。
 * 默认 provider=local（不把文件发给任何外部接口）。
 */
export function loadOcrConfig(root = ROOT) {
  const file = readRootConfig(root);
  const raw = file?.ocr && typeof file.ocr === 'object' && !Array.isArray(file.ocr) ? file.ocr : {};
  const envProvider = String(process.env.STELLAR_OCR_PROVIDER || '').trim().toLowerCase();
  const provider = PROVIDERS.has(envProvider) ? envProvider : (PROVIDERS.has(raw.provider) ? raw.provider : 'local');
  const purpose = PURPOSES.has(raw.purpose) ? raw.purpose : 'text_recognition';
  return {
    provider,
    purpose,
    apiUrl: typeof raw.apiUrl === 'string' && raw.apiUrl.trim() ? raw.apiUrl.trim() : DEFAULT_API_URL,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    apiKeyEnv: typeof raw.apiKeyEnv === 'string' && raw.apiKeyEnv.trim() ? raw.apiKeyEnv.trim() : DEFAULT_KEY_ENV,
    timeoutMs: num(raw.timeoutMs, DEFAULT_TIMEOUT_MS, 5000, 240000)
  };
}

function mimeFor(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  if (ext === '.tif' || ext === '.tiff') return 'image/tiff';
  if (ext === '.doc') return 'application/msword';
  if (ext === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === '.ppt') return 'application/vnd.ms-powerpoint';
  if (ext === '.pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return 'application/octet-stream';
}

// 官方 rich_layout_recognition 会用全角竖线（<｜ref｜>），普通模式偶尔用半角；
// 两种都要认，否则版面标记会漏进正文。
const OCR_BLOCKS = /<[|｜]ref[|｜]>([\s\S]*?)<[|｜]\/ref[|｜]>\s*<[|｜]box[|｜]>\s*\[\[\s*([^\]]+?)\s*\]\]\s*<[|｜]\/box[|｜]>/g;
const OCR_REF = /<[|｜]ref[|｜]>([\s\S]*?)<[|｜]\/ref[|｜]>/g;
const OCR_TYPE_WORDS = new Set([
  'text', 'title', 'table', 'image', 'figure', 'formula', 'equation', 'caption',
  'header', 'footer', 'page_number', 'page-number', 'list', 'reference', 'code', 'other'
]);

function ocrTypeWord(value) {
  return String(value || '').replace(/<[|｜]\/?[^|｜>]+[|｜]>/g, '').trim().toLowerCase();
}

/** 去掉官方 OCR 的版面标记，只留下人读的文字。 */
export function stripOcrMarkup(text) {
  return String(text || '')
    // <|ref|>text<|/ref|> 这类「块类型」不是正文，整段删掉；其它 ref 里的文字保留。
    .replace(OCR_REF, (all, inner) => (OCR_TYPE_WORDS.has(ocrTypeWord(inner)) ? '' : inner))
    .replace(/<[|｜]box[|｜]>[\s\S]*?<[|｜]\/box[|｜]>/g, '')
    .replace(/<[|｜]\/?[^|｜>]+[|｜]>/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 解析官方 OCR 正文里的 <|ref|>…<|/ref|><|box|>[[x1,y1,x2,y2]]<|/box|>。
 * 返回 {text, x, y, w, h, x0, y0, x1, y1}，坐标仍是 0–1000 的归一化值。
 */
export function extractOcrBlocks(text) {
  const source = String(text || '');
  const out = [];
  const re = new RegExp(OCR_BLOCKS.source, 'g');
  let m;
  while ((m = re.exec(source))) {
    const nums = m[2].split(',').map((x) => Number(String(x).trim()));
    const start = re.lastIndex;
    const next = source.slice(start).search(/<[|｜]ref[|｜]>/);
    const trailing = next >= 0 ? source.slice(start, start + next) : source.slice(start);
    // rich_layout_recognition 的 ref 是块类型（text/title/table…），正文在 box 后面；
    // 普通模式若把正文写进 ref，这里也兼容。
    const label = ocrTypeWord(m[1]);
    const typed = OCR_TYPE_WORDS.has(label);
    const body = [typed ? '' : stripOcrMarkup(m[1]), stripOcrMarkup(trailing)].filter(Boolean).join('\n').trim();
    re.lastIndex = next >= 0 ? start + next : source.length;
    if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n))) continue;
    const [x0, y0, x1, y1] = nums.map((n) => Math.max(0, Math.min(1000, n)));
    const w = Math.max(0, x1 - x0);
    const h = Math.max(0, y1 - y0);
    out.push({
      text: body,
      type: typed ? label : '',
      x: x0, y: y0, w, h, x0, y0, x1, y1
    });
  }
  return out;
}

function pageText(text) {
  return stripOcrMarkup(text);
}

function isPageIncomplete(page) {
  return String(page?.finish_reason || page?.finishReason || '').toLowerCase() === 'length';
}

function mapPages(response) {
  const raw = Array.isArray(response?.pages) ? response.pages : [];
  const firstIndex = raw.length ? Number(raw[0]?.index) : 0;
  // 官方返回的 index 是 0 起（第一页 index=0）；若上游改成 1 起，就按 1 起处理。
  const pageOffset = Number.isFinite(firstIndex) && firstIndex === 0 ? 1 : 0;
  return raw.map((page, i) => {
    const text = String(page?.text || '');
    const index = Number(page?.index);
    return {
      page: Number.isFinite(index) ? index + pageOffset : i + 1,
      index: Number.isFinite(index) ? index : i,
      text: pageText(text),
      rawText: text,
      blocks: extractOcrBlocks(text),
      finishReason: String(page?.finish_reason || page?.finishReason || ''),
      incomplete: isPageIncomplete(page)
    };
  });
}

function statusError(status, body) {
  const apiCode = body?.error?.code || body?.error?.type || '';
  const apiMessage = body?.error?.message || '';
  const suffix = [apiCode, apiMessage].filter(Boolean).join('：').slice(0, 300);
  if (status === 401 || status === 403) return { code: 'OCR_AUTH', note: 'DeepSeek OCR 鉴权失败（检查 DEEPSEEK_API_KEY）' + (suffix ? '：' + suffix : '') };
  if (status === 402) return { code: 'OCR_BALANCE', note: 'DeepSeek OCR 余额/额度不足' + (suffix ? '：' + suffix : '') };
  if (status === 408 || status === 504) return { code: 'OCR_TIMEOUT', note: 'DeepSeek OCR 超时' + (suffix ? '：' + suffix : '') };
  if (status === 413) return { code: 'OCR_TOO_LARGE', note: 'DeepSeek OCR 文件太大（上限 100 MiB）' + (suffix ? '：' + suffix : '') };
  if (status === 429) return { code: 'OCR_RATE_LIMIT', note: 'DeepSeek OCR 被限流，稍后再试' + (suffix ? '：' + suffix : '') };
  if (status >= 500) return { code: 'OCR_UPSTREAM', note: 'DeepSeek OCR 上游错误（HTTP ' + status + '）' + (suffix ? '：' + suffix : '') };
  return { code: 'OCR_HTTP', note: 'DeepSeek OCR 返回 HTTP ' + status + (suffix ? '：' + suffix : '') };
}

/**
 * 调官方 OCR。成功返回 {ok:true,text,pages,pageCount,usage,ms,provider,purpose}；
 * 失败返回 {ok:false,code,note,ms,provider}，不抛异常，方便调用方回退。
 */
export async function ocrWithDeepSeek(filePath, { config, provider = 'deepseek' } = {}) {
  const started = Date.now();
  const cfg = config || loadOcrConfig();
  const abs = path.resolve(String(filePath || ''));
  let st;
  try { st = fs.statSync(abs); } catch {
    return { ok: false, code: 'OCR_NOT_FOUND', note: '找不到文件：' + abs, ms: Date.now() - started, provider };
  }
  if (!st.isFile()) return { ok: false, code: 'OCR_NOT_FILE', note: '不是文件：' + abs, ms: Date.now() - started, provider };
  if (st.size <= 0) return { ok: false, code: 'OCR_EMPTY', note: '文件是空的', ms: Date.now() - started, provider };
  if (st.size > MAX_BYTES) return { ok: false, code: 'OCR_TOO_LARGE', note: '文件 ' + (st.size / 1048576).toFixed(1) + ' MiB，超过官方 100 MiB 上限', ms: Date.now() - started, provider };
  const ident = resolveSearchApiKey({ apiKey: cfg.apiKey, apiKeyEnv: cfg.apiKeyEnv });
  if (!ident.key) {
    return {
      ok: false,
      code: 'OCR_NO_KEY',
      note: '没找到 DeepSeek API key（config.json 的 ocr.apiKey / 环境变量 ' + cfg.apiKeyEnv + ' / DSH 凭据）',
      ms: Date.now() - started,
      provider
    };
  }
  let buffer;
  try { buffer = fs.readFileSync(abs); } catch (error) {
    return { ok: false, code: 'OCR_READ_FAILED', note: '读文件失败：' + (error?.message || error), ms: Date.now() - started, provider };
  }
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeFor(abs) }), path.basename(abs));
  form.append('purpose', cfg.purpose);
  let res;
  try {
    res = await fetch(cfg.apiUrl, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + ident.key },
      body: form,
      signal: AbortSignal.timeout(cfg.timeoutMs)
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      ok: false,
      code: timedOut ? 'OCR_TIMEOUT' : 'OCR_NETWORK',
      note: timedOut ? 'DeepSeek OCR 超时（' + Math.round(cfg.timeoutMs / 1000) + ' 秒）' : '连不上 DeepSeek OCR：' + String(error?.cause?.message || error?.message || error).slice(0, 240),
      ms: Date.now() - started,
      provider
    };
  }
  let body = null;
  let raw = '';
  try { raw = await res.text(); } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
  try { body = raw ? JSON.parse(raw) : null; } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
  if (!res.ok) {
    const mapped = statusError(res.status, body);
    return { ...mapped, ok: false, ms: Date.now() - started, provider };
  }
  if (body?.error) {
    const code = String(body.error.code || body.error.type || 'OCR_API_ERROR');
    return { ok: false, code, note: 'DeepSeek OCR 返回错误：' + String(body.error.message || code).slice(0, 300), ms: Date.now() - started, provider };
  }
  const pages = mapPages(body);
  if (!pages.length) return { ok: false, code: 'OCR_EMPTY_RESULT', note: 'DeepSeek OCR 没有返回任何页', ms: Date.now() - started, provider };
  if (pages.length > MAX_PAGES) return { ok: false, code: 'OCR_TOO_MANY_PAGES', note: '官方 OCR 返回 ' + pages.length + ' 页，超过 1000 页上限', ms: Date.now() - started, provider };
  const text = pages.map((p) => p.text).filter(Boolean).join('\n\n');
  return {
    ok: Boolean(text),
    text,
    pages,
    pageCount: Number(body.page_count) || pages.length,
    usage: body.usage || null,
    purpose: cfg.purpose,
    provider,
    keySource: ident.source,
    ms: Date.now() - started,
    note: text ? '' : '官方 OCR 没认出文字'
  };
}

/** 只判断配置是否「愿意走官方」；local 永远返回 false。 */
export function officialOcrEnabled(config = loadOcrConfig()) {
  return config.provider === 'deepseek' || config.provider === 'auto';
}

export { DEFAULT_API_URL as DEEPSEEK_OCR_URL, MAX_BYTES as DEEPSEEK_OCR_MAX_BYTES, MAX_PAGES as DEEPSEEK_OCR_MAX_PAGES, PROVIDERS as OCR_PROVIDERS, ROOT as OCR_ROOT };
