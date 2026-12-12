// 钉住 check-module-exports.mjs：既能抓到「导入了没导出的名字」，也不误报无分号风格与 export *。
// 背景见 check-module-exports.mjs 顶部注释（2026-12-12 桥接起不来）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModuleExports } from './check-module-exports.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
let failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log('ok   ' + name);
  else { failed++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
};

// 1) 真实代码树必须干净
const live = checkModuleExports(path.join(root, 'src'));
check('src 树无缺失导出', live.ok, JSON.stringify(live.problems.slice(0, 3)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-exports-'));
const write = (name, text) => fs.writeFileSync(path.join(tmp, name), text, 'utf8');

// 2) 缺 export 必须报出来（就是 2026-12-12 桥接那次）
write('core-like.js', "export const SLANG_FILE = 'a';\nconst SOCIAL_V2_FILE = 'b';\n");
write('entry-like.js', "import { SLANG_FILE, SOCIAL_V2_FILE } from './core-like.js';\nconsole.log(SLANG_FILE, SOCIAL_V2_FILE);\n");
const bad = checkModuleExports(tmp);
check('能抓到缺失的具名导出', !bad.ok && bad.problems.some((p) => p.missing.includes('SOCIAL_V2_FILE')), JSON.stringify(bad.problems));

// 3) 无分号 + 普通 const 不算缺失（file-cabinet.js 的写法）
fs.rmSync(path.join(tmp, 'entry-like.js'));
write('core-like.js', "export const CABINET_MAX_BYTES = 512\nexport const OTHER = 1\n");
write('entry-like.js', "import { CABINET_MAX_BYTES, OTHER } from './core-like.js';\n[1].forEach(() => console.log(CABINET_MAX_BYTES, OTHER));\n");
const noSemi = checkModuleExports(tmp);
check('无分号导出不误报', noSemi.ok, JSON.stringify(noSemi.problems));

// 4) export * 视为不确定，不误报
fs.rmSync(path.join(tmp, 'entry-like.js'));
write('barrel.js', "export * from './core-like.js';\n");
write('entry-like.js', "import { CABINET_MAX_BYTES } from './barrel.js';\nconsole.log(CABINET_MAX_BYTES);\n");
const star = checkModuleExports(tmp);
check('export * 不误报', star.ok, JSON.stringify(star.problems));

// 5) 导入不存在的相对文件要报
fs.rmSync(path.join(tmp, 'entry-like.js'));
write('entry-like.js', "import { x } from './nope.js';\nconsole.log(x);\n");
const missingFile = checkModuleExports(tmp);
check('缺失文件会报', !missingFile.ok);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? 'test-module-exports: ' + failed + ' failed' : 'test-module-exports: all passed');
process.exitCode = failed ? 1 : 0;
