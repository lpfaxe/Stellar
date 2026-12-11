// P3 拆分后，bridge 的源码分布在 bridge.js 与 bridge/ 子模块里。
// 测试做源码级契约断言时应当把它们当成一个整体读，避免因为搬迁而假红。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRIDGE_SOURCE_FILES = [
  'bridge.js',
  'bridge/core.js',
  'bridge/console-server.js',
  'bridge/incoming.js',
  'bridge/routes/social-v2.js',
];

export function readBridgeSource(bridgeFile) {
  const bridgePath = bridgeFile instanceof URL ? fileURLToPath(bridgeFile) : bridgeFile;
  const dir = path.dirname(bridgePath);
  return BRIDGE_SOURCE_FILES
    .map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'))
    .join('\n');
}
