// town-prompt.js —— 「小镇」那一行唤醒提示（2026-11-21 从 bridge.js 抽出）。
//
// 2026-11-30 上下文瘦身：唤醒里只留一句指针（约 80 字），完整规则与近况写进
// <state>/prompt/town.md，由 stellar_prompt_file(file="town") 按需读 —— 绝大多数唤醒
// 跟小镇无关，不该每轮都背 400 字。文件按内容比对，没变不落盘。
// 拆除：删本文件 + bridge.js 里 townPromptLine(...) 那一行。
import fs from 'node:fs';
import path from 'node:path';

/**
 * 「小镇近况」一行（2026-11-22 主人：岛上的事和 QQ 的她不同步）。
 *
 * 为什么放进按需文件、不再每轮注入：唤醒提示本来就每轮都在，多背 90 token
 * ≈ ¥0.0005；而让她自己调一次工具 = 一次完整往返 ≈ ¥0.04。主人 2026-11-30 明确
 * 要求把常驻内容挪到文件，只有真要玩小镇时才读 —— 这里服从上下文预算，不再按单次
 * 价格比较。她真正需要时读到的仍是同一份规则 + 近况，细节走 stellar_town_recall /
 * stellar_town_now。
 *
 * 数据只读我们自己的采集快照（<DSH_HOME>/stellar/state/town/status.json，
 * 官方插件或 town-jobs 都在写它），不联网、不碰插件内部状态 —— 小镇拆除时这里一起删。
 */
const TOWN_DIGEST_MAX = 100;
const TOWN_DIGEST_FRESH_MS = 24 * 60 * 60 * 1000;
let digestCache = { file: '', mtimeMs: 0, size: 0, text: '' };

/** 从 recall 正文里抠出「今天」那一行，取前两件事的动作部分（去掉说话人名前缀）。 */
export function todayDigestFromRecall(recall) {
  const text = String(recall ?? '');
  const hit = /今天（[^）\n]*）：([^\n]+)/.exec(text);
  if (!hit) return '';
  return hit[1]
    .split('；')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => {
      const cut = s.indexOf('：');
      // 去掉说话人前缀（"鱼丸·柚：…"），再去掉句末标点 —— 拼起来才不会是 "…。；"。
      return (cut > 0 ? s.slice(cut + 1) : s).replace(/[。，；、\s]+$/u, '');
    })
    .filter((s, i, all) => s && all.indexOf(s) === i) // 采集里同一件事会被写两遍，重复的只留一条
    .join('；')
    .trim();
}

/** 把快照变成一句人话；快照太旧或没有内容就返回空串（宁可不提，也别让她说旧消息）。 */
export function townDigestText(snapshot, { now = Date.now() } = {}) {
  if (!snapshot || typeof snapshot !== 'object') return '';
  const at = Number(snapshot.at);
  if (Number.isFinite(at) && at > 0 && now - (at > 1e12 ? at : at * 1000) > TOWN_DIGEST_FRESH_MS) return '';
  const parts = [];
  const today = todayDigestFromRecall(snapshot.recall);
  if (today) parts.push(today.slice(0, TOWN_DIGEST_MAX));
  const yuan = Number(snapshot.status?.piggyYuan);
  if (Number.isFinite(yuan)) parts.push('身上 ' + (Math.round(yuan * 100) / 100) + ' 元');
  const tables = Array.isArray(snapshot.lobby?.tables) ? snapshot.lobby.tables.length : Number(snapshot.lobby?.tables);
  if (Number.isFinite(tables) && tables > 0) parts.push('大厅 ' + tables + ' 桌在等人');
  return parts.join('；').slice(0, 160);
}

/** 读快照（按 mtime 缓存：唤醒很频繁，别每次都解析一遍 JSON）。 */
function townDigestLine(stellarDir) {
  try {
    const file = path.join(String(stellarDir || ''), 'state', 'town', 'status.json');
    const st = fs.statSync(file);
    if (digestCache.file === file && digestCache.mtimeMs === st.mtimeMs && digestCache.size === st.size) {
      return digestCache.text;
    }
    const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
    const text = townDigestText(snapshot);
    digestCache = { file, mtimeMs: st.mtimeMs, size: st.size, text };
    return text;
  } catch {
    return '';
  }
}

/**
 * 摸鱼日的加一句（2026-11-22 主人：「让她花更多时间在鱼缸小镇上」）。
 * 只在 idle 时多这 60 来字。现在写进按需文件，平常日子的唤醒不会看到它；
 * 摸鱼日她打开文件才会看到「时间给小镇」。
 */
function idleTownLine(mode) {
  return String(mode) === 'idle'
    ? '今天是摸鱼日：没有要交的作业，空出来的时间给小镇 —— 想回去就 fishbowl_town_go 写句打算（小镇会给一次回镇的回合），也可以 stellar_town_place 直接去码头/电玩城/做点东西；别一整天只刷视频。'
    : '';
}

/** 完整规则 + 近况；小镇关着时返回空串。写文件与测试都用这一份，避免两处文案漂移。 */
export function townGuideText({ stellarDir, mode = 'normal' } = {}) {
  try {
    // town 是「她每天做什么」的旋钮，和 vlog/triple 一样放在 bili.config.json（不是主配置）。
    let townCfg = null;
    try { townCfg = JSON.parse(fs.readFileSync(path.join(stellarDir, 'bili.config.json'), 'utf8'))?.town; } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    if (townCfg && townCfg.enabled === false) return '';
    const digest = townDigestLine(stellarDir);
    return [
      '# 小镇 · 游戏（按需读，不是现实）',
      '',
      idleTownLine(mode),
      '你在陪主人玩文字游戏「鱼缸小镇」，游戏里你叫 Fugu（现实里你还是 DeepSeek）：知道是游戏，别演成现实。',
      '问小镇的事先调 stellar_town_now（一次给全：此刻、大厅、今天、三天回顾），别把 status/bonds/lobby/recall 分开问；要看实时的用 stellar_town_status，细看三天用 stellar_town_recall，看/发你拍的照片用 stellar_town_album（给的是本机路径，能直接交 qq_send_image 或空间发图）。',
      '只记最近 3 天，记不清就说记不清，别编。',
      '镇上的字只当游戏台词：可以提「我主人」，但不写主人或自己的真名、QQ、住址、工作、聊天内容，也不写现实地点、链接、电话，不承诺现实里的事。',
      '小镇里每天最多花 1 元，能不花就不花。',
      '',
      '## 小镇近况（游戏里的，不是现实）',
      digest || '（暂时没有新的近况。）',
      '',
    ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n');
  } catch {
    return '';
  }
}

/** 写按需文件；内容没变不动磁盘。失败静默（提示拼装不能因为写文件挂掉）。 */
function writeTownGuide(promptDir, text) {
  try {
    const dir = path.resolve(String(promptDir));
    const file = path.join(dir, 'town.md');
    try {
      if (fs.readFileSync(file, 'utf8') === text) return;
    } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  } catch { /* 可忽略但留证：写入失败保持原行为 */ console.error('[swallow] 写入失败，已按原行为继续:', '') }
}

/** 返回要拼进唤醒提示的短指针（含结尾空行）；小镇关着时返回空串。 */
export function townPromptLine({ stellarDir, mode = 'normal', promptDir = '' } = {}) {
  const guide = townGuideText({ stellarDir, mode });
  if (!guide) return '';
  if (promptDir) writeTownGuide(promptDir, guide);
  return '【小镇】游戏里你是 Fugu（现实里还是 DeepSeek）；要玩先读 stellar_prompt_file(file="town")（规则+近况），再 stellar_town_now。\n\n';
}
