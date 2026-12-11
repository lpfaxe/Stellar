/**
 * 空 catch 扫描/标注（2026-12-11 P2-3）。
 *
 * 只做静态分析：找出 catch 体里没有可执行语句、也没有「可忽略/留证」标记的块。
 * 不执行代码，不改变控制流；修复脚本只往 catch 体内插注释/日志。
 */

export function stripComments(source) {
  return String(source)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 把注释与字符串内容替换成空格，长度不变；用于只在代码里找 catch 关键字。 */
export function maskCode(source) {
  const text = String(source);
  const out = [...text];
  let state = 'code';
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (state === 'code') {
      if (c === '/' && n === '/') { out[i] = ' '; out[i + 1] = ' '; state = 'line'; i++; continue; }
      if (c === '/' && n === '*') { out[i] = ' '; out[i + 1] = ' '; state = 'block'; i++; continue; }
      if (c === "'" || c === '"' || c === '\'') { out[i] = ' '; state = c; continue; }
    } else if (state === 'line') {
      if (c === '\n') state = 'code';
      else out[i] = ' ';
    } else if (state === 'block') {
      if (c === '*' && n === '/') { out[i] = ' '; out[i + 1] = ' '; state = 'code'; i++; }
      else if (c !== '\n') out[i] = ' ';
    } else {
      if (c === '\\') { out[i] = ' '; if (i + 1 < text.length) { out[i + 1] = ' '; i++; } continue; }
      if (c === state) { out[i] = ' '; state = 'code'; }
      else if (c !== '\n') out[i] = ' ';
    }
  }
  return out.join('');
}

export function matchingBrace(source, open) {
  let depth = 0;
  let state = 'code';
  for (let i = open; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (state === 'code') {
      if (c === '/' && n === '/') { state = 'line'; i++; continue; }
      if (c === '/' && n === '*') { state = 'block'; i++; continue; }
      if (c === "'" || c === '"' || c === '\'') { state = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return i; }
    } else if (state === 'line') {
      if (c === '\n') state = 'code';
    } else if (state === 'block') {
      if (c === '*' && n === '/') { state = 'code'; i++; }
    } else {
      if (c === '\\') { i++; continue; }
      if (c === state) state = 'code';
    }
  }
  return -1;
}

/**
 * @returns {{open:number, close:number, param:string, body:string, line:number, context:string}[]}
 */
export function findEmptyCatches(source) {
  const text = String(source);
  const masked = maskCode(text);
  const re = /catch\s*(?:\(([^)]*)\))?\s*\{/g;
  const rows = [];
  let m;
  while ((m = re.exec(masked))) {
    const open = m.index + m[0].lastIndexOf('{');
    const close = matchingBrace(text, open);
    if (close < 0) { re.lastIndex = open + 1; continue; }
    const body = text.slice(open + 1, close);
    if (stripComments(body).trim()) { re.lastIndex = close + 1; continue; }
    const line = text.slice(0, m.index).split(/\r?\n/).length;
    const lines = text.split(/\r?\n/);
    const context = lines.slice(Math.max(0, line - 4), Math.min(lines.length, line + 2)).join('\n');
    rows.push({ open, close, param: String(m[1] || '').trim(), body, line, context });
    re.lastIndex = close + 1;
  }
  return rows;
}

/** 按 catch 前几行猜这次失败属于哪类；只用于决定注释文案/是否要留日志。 */
export function classifyCatch(context) {
  const text = String(context || '');
  if (/JSON\.parse|->\s*parse|decode|encode/i.test(text)) return { kind: 'risky', label: '解析' };
  if (/readFile|readdir|statSync|lstat|读取|读文件/i.test(text)) return { kind: 'risky', label: '读取' };
  if (/writeFile|appendFile|renameSync|写入|写文件/i.test(text)) return { kind: 'risky', label: '写入' };
  if (/fetch|https?:|request\(|connect\(|listen\(|网络|请求/i.test(text)) return { kind: 'risky', label: '网络' };
  if (/setInterval|setTimeout|定时/i.test(text)) return { kind: 'risky', label: '定时器' };
  if (/spawn|exec|子进程/i.test(text)) return { kind: 'risky', label: '子进程' };
  if (/unlink|rmSync|rmdir|closeSync|close\(|destroy|kill\(|cleanup|清除|清理|关闭|忽略|best.?effort/i.test(text)) return { kind: 'cleanup', label: '清理' };
  return { kind: 'unknown', label: '兜底' };
}
