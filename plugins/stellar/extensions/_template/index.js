/**
 * 扩展模板入口。
 *
 * 宿主调用 activate(api) 后，这里自动扫描同目录的 tools/*.js 与 cards/*.js：
 *   tools/<name>.js  export const tool = { name, description, input, handler }
 *   cards/<name>.js  export const card = { id, title, tab, order, html }
 * 新增能力必须先在 manifest.json 的 permissions 里声明，否则宿主拒绝注册。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

async function listJs(dir) {
  try {
    const names = await fs.readdir(dir);
    return names.filter((name) => name.endsWith('.js')).sort();
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function activate(api) {
  const toolsDir = path.join(here, 'tools');
  for (const file of await listJs(toolsDir)) {
    const mod = await import(pathToFileURL(path.join(toolsDir, file)).href);
    if (!mod.tool) throw new Error('tools/' + file + ' 没有导出 tool');
    api.registerTool(mod.tool);
  }

  const cardsDir = path.join(here, 'cards');
  for (const file of await listJs(cardsDir)) {
    const mod = await import(pathToFileURL(path.join(cardsDir, file)).href);
    if (!mod.card) throw new Error('cards/' + file + ' 没有导出 card');
    api.registerCard(mod.card);
  }

  api.registerJob({
    id: 'heartbeat',
    everyMs: 3600000,
    run: () => api.log('模板扩展心跳：这一小时还活着'),
  });

  api.log('模板扩展已激活：工具 ' + api.id + '，卡片 ext_' + api.id + '_status');
}
