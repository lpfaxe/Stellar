// 安全版 Web Search / Fetch MCP server（stdio）。由 DSH 的 MCP 客户端 spawn。
//
// 安全设计：
// - 只暴露只读工具 `web_search` 与 `web_fetch`：查网络用语/梗/黑话、抓取网页正文。
// - 不暴露任何本地文件、命令执行、写操作。
// - 查询词做基础清洗：去 CQ 码、控制字符、超长截断。
// - 搜索：**优先走 DeepSeek 直连搜索接口**（src/web-search.js 的 deepseekApiSearch：一次
//   POST https://api.deepseek.com/v1/tools/search，凭据取 config/env/DSH 的 .credentials.yaml），
//   它不可用时回退 AnySearch（一次 POST https://api.anysearch.com/v1/search，没有
//   `ANYSEARCH_API_KEY` 时走它自己的匿名额度），再回退 DeepSeek 模型轮次，最后回退 Bing（RSS 优先）。
// - `web_fetch` 仅允许 http/https：
//   - 禁止 URL 内嵌凭据；
//   - 禁止 localhost / .local / 私有 IP / 环回 / 链路本地 / CGNAT 等内网地址；
//   - 域名会先做 DNS 解析并检查全部解析结果，避免解析到内网；
//   - 手动跟随重定向，每一跳都重新校验；
//   - 响应体按字节流限量读取，避免超大响应拖垮进程。
// - 搜索结果/抓取结果仅作为“候选解释”，最终是否入库仍由控制台人工确认。
import path from 'node:path';
import { safeFetch } from './safe-fetch.js';
import { webSearch } from './web-search.js';
import { spillText, spillJson, capStrings } from './tool-spill.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

/**
 * 项目根目录（用于读 config.json 的 webSearch 段）。
 *
 * 不能用 `import.meta.url`：离线测试会把本文件塞进 vm 上下文执行（那里没有 import.meta，
 * 直接是语法错误）。DSH 以 `node <本文件绝对路径>` 启动 MCP，所以 argv[1] 就是本文件；
 * 取它的上一级 `src/` 的父目录即可。取不到时退回 cwd（测试环境正好从仓库根运行）。
 */
function projectRoot() {
  try {
    const entry = String(process.argv[1] ?? '');
    if (entry) {
      const dir = path.dirname(path.resolve(entry));
      if (path.basename(dir) === 'src') return path.dirname(dir);
    }
  } catch { /* 可忽略：原逻辑有意兜底 */ }
  return process.cwd();
}

function sanitizeQuery(query) {
  return String(query ?? '')
    // 去掉 CQ 码（[CQ:xxx]）
    .replace(/\[CQ:[^\]]*\]/gi, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

const server = new McpServer({ name: 'web-search-safe', version: '0.2.0-r4' });

server.tool(
  'web_search',
  '只读联网搜索：优先走 DeepSeek 搜索接口（最快、摘要最全），不可用时自动回退 AnySearch、DeepSeek 模型轮次，最后回退 Bing。返回标题/URL/摘要，不执行任何本地操作。适合查网络用语、梗、事实性问题和热点。',
  { query: z.string().describe('要搜索确认的网络用语/黑话/梗/事实性问题') },
  async ({ query }) => {
    const clean = sanitizeQuery(query);
    if (!clean) {
      return { content: [{ type: 'text', text: '查询词为空，已拒绝。' }], isError: true };
    }
    try {
      const result = await webSearch(clean, { root: projectRoot() });
      // 只裁长文本字段（snippet/summary 等），JSON 结构保持可解析；整段过长再落盘。
      const trimmed = capStrings(result, 800);
      const json = JSON.stringify(trimmed, null, 2);
      if (json.length <= 3000) return { content: [{ type: 'text', text: json }] };
      const saved = spillJson(result, { tool: 'web_search' });
      // 落盘后只回前 5 条 + 更短的摘要，保证这块仍是合法 JSON 且在 3000 字以内。
      const brief = {
        ...trimmed,
        results: (Array.isArray(trimmed.results) ? trimmed.results : []).slice(0, 5).map((r) => ({
          ...r,
          ...(typeof r.snippet === 'string' ? { snippet: r.snippet.slice(0, 220) } : {})
        })),
        resultsTruncated: true,
        fullInFile: saved.file
      };
      if (typeof brief.answer === 'string' && brief.answer.length > 400) brief.answer = brief.answer.slice(0, 400) + '…';
      const blocks = [
        { type: 'text', text: JSON.stringify(brief, null, 2) },
        { type: 'text', text: `（完整结果 ${json.length} 字已存到 ${saved.file}；要看其余条目用 stellar_spill_read 分段读）` }
      ];
      return { content: blocks };
    } catch (error) {
      return {
        content: [{ type: 'text', text: `搜索失败：${error?.message ?? error}` }],
        isError: true,
      };
    }
  }
);

server.tool(
  'web_fetch',
  '只读抓取 HTTP(S) 网页正文。超长网页只返回头尾并落盘，完整内容在返回的 spill 路径里（用 stellar_spill_read 分段读）。禁止访问内网/本机地址，不执行任何本地操作。',
  { url: z.string().describe('要抓取的 http(s) URL') },
  async ({ url }) => {
    try {
      const result = await safeFetch(url);
      const raw = typeof result?.body === 'string' ? result.body : '';
      if (raw.length > 3000) {
        // 有些站点（bilibili / MDN 的 CDN）不协商也会回 gzip：safeFetch 不解压，
        // 正文是二进制乱码，落盘没意义，只提示换页面。
        if (raw.startsWith('\u001f\u008b')) {
          result.body = raw.slice(0, 400);
          result.note = '响应被 gzip 压缩但 safeFetch 不解压，正文不可读；换一个页面或直接看链接。';
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        const saved = spillText(raw, { tool: 'web_fetch', max: 3000, head: 2500, tail: 400 });
        result.body = saved.text;
        result.fullChars = raw.length;
        result.spillPath = saved.file;
      }
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text', text: `抓取失败：${error?.message ?? error}` }],
        isError: true,
      };
    }
  }
);

await server.connect(new StdioServerTransport());
