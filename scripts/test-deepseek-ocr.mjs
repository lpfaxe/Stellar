// DeepSeek 官方 OCR 客户端：配置、版面标记、multipart 契约、错误映射。
// 只 mock fetch，不发真实请求；真实联调见 PITFALLS 的实测记录。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  extractOcrBlocks,
  loadOcrConfig,
  ocrWithDeepSeek,
  stripOcrMarkup
} from '../plugins/stellar/tools/lib/deepseek-ocr.mjs';

test('官方 OCR 配置默认 local，显式 deepseek/auto 才放行外发', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-ocr-cfg-'));
  try {
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ ocr: { provider: 'auto', purpose: 'rich_layout_recognition', timeoutMs: 12345 } }));
    const cfg = loadOcrConfig(dir);
    assert.equal(cfg.provider, 'auto');
    assert.equal(cfg.purpose, 'rich_layout_recognition');
    assert.equal(cfg.timeoutMs, 12345);
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({}));
    assert.equal(loadOcrConfig(dir).provider, 'local', '没配置时必须默认本地');
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('版面标记：ref 留文字、box 只留归一化坐标', () => {
  const text = '<|ref|>第7章 固体<|/ref|><|box|>[[10,20,300,400]]<|/box|>\n正文<|ref|>图 7.5<|/ref|><|box|>[[0,500,1000,600]]<|/box|>';
  assert.equal(stripOcrMarkup(text), '第7章 固体\n正文图 7.5');
  const blocks = extractOcrBlocks(text);
  assert.equal(blocks.length, 2);
  assert.deepEqual({ x: blocks[0].x, y: blocks[0].y, w: blocks[0].w, h: blocks[0].h }, { x: 10, y: 20, w: 290, h: 380 });
  assert.equal(blocks[1].text, '图 7.5');

  // 实测 rich_layout_recognition 用全角竖线，且 ref 里是块类型、正文在 box 后面。
  const rich = '<｜ref｜>text<｜/ref｜><｜box｜>[[24,305,974,487]]<｜/box｜> 官方OCR测试\n<｜ref｜>text<｜/ref｜><｜box｜>[[24,611,974,807]]<｜/box｜> 合同金额 12800 元';
  assert.equal(stripOcrMarkup(rich), '官方OCR测试\n合同金额 12800 元');
  const richBlocks = extractOcrBlocks(rich);
  assert.equal(richBlocks.length, 2);
  assert.equal(richBlocks[0].type, 'text');
  assert.equal(richBlocks[0].text, '官方OCR测试');
  assert.equal(richBlocks[1].text, '合同金额 12800 元');
  assert.deepEqual({ x: richBlocks[1].x, y: richBlocks[1].y, w: richBlocks[1].w, h: richBlocks[1].h }, { x: 24, y: 611, w: 950, h: 196 });
});

test('multipart 只发 file/purpose，响应按 1 起页码映射并去标记', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-ocr-api-'));
  const file = path.join(dir, 'sample.pdf');
  fs.writeFileSync(file, '%PDF-1.4\n%%EOF');
  const oldFetch = globalThis.fetch;
  const oldKey = process.env.DEEPSEEK_API_KEY;
  let captured = null;
  try {
    process.env.DEEPSEEK_API_KEY = 'test-key';
    globalThis.fetch = async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({
        id: 'ocr_test',
        object: 'ocr.result',
        purpose: 'text_recognition',
        page_count: 1,
        pages: [{
          index: 0,
          text: '<|ref|>合同金额<|/ref|><|box|>[[10,20,300,400]]<|/box|>\n12800 元',
          finish_reason: 'stop'
        }],
        usage: { total_tokens: 12 }
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const cfg = { ...loadOcrConfig(dir), provider: 'deepseek', apiKey: '', apiUrl: 'https://api.example.test/v1/tools/ocr', purpose: 'text_recognition' };
    const r = await ocrWithDeepSeek(file, { config: cfg, provider: 'deepseek' });
    assert.equal(r.ok, true, r.note);
    assert.equal(r.pages[0].page, 1, 'index=0 要映射成第 1 页');
    assert.equal(r.text, '合同金额\n12800 元');
    assert.equal(r.pages[0].blocks[0].x, 10);
    assert.equal(captured.url, 'https://api.example.test/v1/tools/ocr');
    assert.equal(captured.init.headers.authorization, 'Bearer test-key');
    const form = captured.init.body;
    assert.ok(form instanceof FormData);
    assert.deepEqual([...form.keys()].sort(), ['file', 'purpose']);
    assert.equal(form.get('purpose'), 'text_recognition');
    assert.equal(form.get('file').name, 'sample.pdf');

    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'insufficient_balance', message: '余额不足' } }), { status: 402 });
    const bad = await ocrWithDeepSeek(file, { config: cfg, provider: 'deepseek' });
    assert.equal(bad.ok, false);
    assert.equal(bad.code, 'OCR_BALANCE');
    assert.match(bad.note, /余额/);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = oldKey;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});
