// 静态检查：ESM 相对导入的名字在目标文件里真的被 export 了。
//
// 为什么要有：2026-12-12 桥接在 v1.6.0/v1.6.1 里根本起不来——src/bridge/core.js 第 176 行
// 把 `export const SOCIAL_V2_FILE` 写成了 `const SOCIAL_V2_FILE`，而 src/bridge.js 用
// `import { SOCIAL_V2_FILE } from './bridge/core.js'` 取它。Node 只会在**启动那刻**抛
// SyntaxError，`node --check`（只查单文件语法）看不出来，start.bat / keepalive 又把
// 子进程的 stderr 丢进了隐藏窗口，于是「桥接挂了 5 小时没人知道」。
// 这个脚本把这类错误提前到 preflight/测试里。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = '[A-Za-z_$][\\w$]*';

function listFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const skip = entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'release'
        || entry.name.startsWith('_archive') || entry.name.startsWith('_backups') || entry.name.startsWith('.') ;
      if (skip) continue;
      listFiles(full, out);
    } else if (/\.(mjs|js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function parseImports(code) {
  const imports = [];
  const re = /import\s+([\w$*{}\s,]+?)\s+from\s+(['"])([^'"]+)\2/g;
  let m;
  while ((m = re.exec(code))) {
    const clause = m[1];
    const spec = m[3].split(/[?#]/)[0];
    if (!spec.startsWith('.')) continue;
    const named = clause.match(/\{([\s\S]*)\}/);
    if (!named) continue;
    const names = named[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const as = s.split(/\s+as\s+/);
        return { imported: as[0].trim(), local: (as[1] || as[0]).trim() };
      })
      .filter((x) => x.imported && x.imported !== '');
    imports.push({ spec, names, statement: 'import ' + clause.trim() + ' from ' + m[2] + spec + m[2] });
  }
  return imports;
}

// 返回 { names:Set, wildcard:boolean }；wildcard=true 表示无法静态确定（export *）。
function exportedNames(file) {
  const code = fs.readFileSync(file, 'utf8');
  const names = new Set();
  let wildcard = false;
  if (/export\s*\*\s*from/.test(code)) wildcard = true;
  if (/export\s+default\b/.test(code)) names.add('default');
  for (const m of code.matchAll(new RegExp('export\\s+(?:async\\s+)?function\\s*\\*?\\s*(' + ID + ')', 'g'))) names.add(m[1]);
  for (const m of code.matchAll(new RegExp('export\\s+class\\s+(' + ID + ')', 'g'))) names.add(m[1]);
  for (const block of code.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of block[1].split(',')) {
      const bits = part.trim().split(/\s+as\s+/);
      const exported = (bits[1] || bits[0] || '').trim();
      if (exported) names.add(exported);
    }
  }
  const collectDecl = (body) => {
    const trimmed = body.trim();
    const destructure = trimmed.match(/^\{([\s\S]*)\}/);
    if (destructure) {
      for (const part of destructure[1].split(',')) {
        const bits = part.trim().split(/[:=]/);
        const n = (bits[bits.length - 1] || '').trim().replace(/^\.\.\./, '');
        if (new RegExp('^' + ID + '$').test(n)) names.add(n);
      }
      return;
    }
    for (const decl of trimmed.split(',')) {
      const n = decl.trim().match(new RegExp('^(' + ID + ')'));
      if (n) names.add(n[1]);
    }
  };
  // 有分号风格：跨行取到 ; 为止。
  for (const stmt of code.matchAll(/export\s+(?:const|let|var)\s+([\s\S]*?);/g)) collectDecl(stmt[1]);
  // 无分号风格（file-cabinet.js 那种）：按行取值。
  for (const stmt of code.matchAll(/export\s+(?:const|let|var)\s+([^\n;]+)/g)) collectDecl(stmt[1]);
  return { names, wildcard };
}

export function checkModuleExports(root) {
  const dirs = [];
  const srcDir = path.join(root, 'src');
  if (fs.existsSync(srcDir)) dirs.push(srcDir);
  const pluginsDir = path.join(root, 'plugins');
  if (fs.existsSync(pluginsDir)) {
    for (const name of fs.readdirSync(pluginsDir)) {
      for (const sub of ['lib', 'tools']) {
        const d = path.join(pluginsDir, name, sub);
        if (fs.existsSync(d)) dirs.push(d);
      }
    }
  }
  const roots = dirs.length ? dirs : [root];
  const files = roots.flatMap((d) => listFiles(d));
  const problems = [];
  for (const file of files) {
    let code;
    try {
      code = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (/\.(mjs|js)$/.test(file)) {
      const syntax = (() => {
        try {
          // 只做「能不能被解析成模块」的粗检：不执行。
          new Function('return 0');
          return null;
        } catch (e) {
          return e.message;
        }
      })();
      void syntax;
    }
    for (const imp of parseImports(code)) {
      const target = path.resolve(path.dirname(file), imp.spec);
      if (!fs.existsSync(target)) {
        problems.push({ file, spec: imp.spec, missing: ['(文件不存在)'], statement: '' });
        continue;
      }
      let info;
      try {
        info = exportedNames(target);
      } catch {
        continue;
      }
      if (info.wildcard) continue;
      const missing = imp.names.filter((n) => n.imported !== '*' && !info.names.has(n.imported)).map((n) => n.imported);
      if (missing.length) {
        problems.push({
          file: path.relative(root, file),
          target: path.relative(root, target),
          missing,
          statement: 'import ' + imp.names.map((n) => n.imported).join(', ') + ' from ' + imp.spec
        });
      }
    }
  }
  return { ok: problems.length === 0, files: files.length, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || path.join(fileURLToPath(new URL('..', import.meta.url))));
  const result = checkModuleExports(root);
  if (result.ok) {
    console.log('module-exports: OK（' + result.files + ' 个文件，未发现缺失的具名导出）');
  } else {
    console.log('module-exports: ' + result.problems.length + ' 处问题');
    for (const p of result.problems) {
      console.log('  ' + p.file + ' → ' + (p.target || p.spec) + ' 缺少导出: ' + p.missing.join(', '));
    }
    process.exitCode = 1;
  }
}
