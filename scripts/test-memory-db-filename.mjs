#!/usr/bin/env node
/**
 * 记忆库文件名解析（2026-12-07 主人 m03840）：
 *   · config.json 的 memory.dbFileName 改名后，所有走 resolveDbFile() 的调用都跟着改；
 *   · 还没迁移（配置名不存在、旧 memory.db 在）时必须继续用旧名，不能凭空建空库；
 *   · 非法文件名（带路径/不是 .db）必须被忽略，退回 memory.db。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-db-name-'));
const surf = path.join(tmp, 'stellar');
const mem = path.join(surf, 'characters', 'deepseek', 'memory');
fs.mkdirSync(mem, { recursive: true });
fs.writeFileSync(path.join(surf, 'characters', 'current.json'), JSON.stringify({ id: 'deepseek', name: '测试角色' }));
fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ memory: { dbFileName: 'memory-vela.db' } }));
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.STELLAR_ROOT = tmp;
delete process.env.STELLAR_MEMORY_DB_NAME;

const mod = await import(pathToFileURL(path.resolve(process.env.INIT_CWD || process.cwd(), 'src', 'memory-db.js')).href);
const name = (p) => path.basename(p);

assert.equal(mod.dbFileName(), 'memory-vela.db', '配置名生效');
assert.equal(name(mod.resolveDbFile()), 'memory-vela.db', '两个文件都没有时用配置名（新装）');
fs.writeFileSync(path.join(mem, 'memory.db'), '');
assert.equal(name(mod.resolveDbFile()), 'memory.db', '只 migrated 前的旧库时回退旧名');
fs.writeFileSync(path.join(mem, 'memory-vela.db'), '');
assert.equal(name(mod.resolveDbFile()), 'memory-vela.db', '新库存在时用新库');

// 非法配置名必须被忽略
fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ memory: { dbFileName: '../evil.db' } }));
assert.equal(mod.dbFileName(), 'memory.db', '带路径的文件名被拒绝');
process.env.STELLAR_MEMORY_DB_NAME = 'memory-vela.db';
assert.equal(mod.dbFileName(), 'memory-vela.db', '环境变量可覆盖（测试/多实例用）');
process.env.STELLAR_MEMORY_DB_NAME = 'bad/name.db';
assert.equal(mod.dbFileName(), 'memory.db', '非法环境变量被拒绝');
delete process.env.STELLAR_MEMORY_DB_NAME;

fs.rmSync(tmp, { recursive: true, force: true });
console.log('✅ 记忆库文件名解析测试通过');
