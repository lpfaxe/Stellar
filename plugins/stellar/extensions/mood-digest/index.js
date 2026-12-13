/**
 * 心情摘要扩展（只读，默认关闭）。
 *
 * 读取 state/mood.json，汇总当日 v/e/w 均值、采样点数与最新标签，
 * 对外提供：
 *   1) 工具 stellar_ext_mood_digest_summary
 *   2) 开发者面板卡片 ext_mood_digest_status
 *   3) 每小时刷新日志任务 mood-digest.refresh
 */
import fs from 'node:fs';
import path from 'node:path';

function round3(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveMoodFile(api) {
  const hostStateRoot = path.dirname(path.dirname(api.dataDir));
  return path.join(hostStateRoot, 'state', 'mood.json');
}

export function summarizeMoodFile(moodFile) {
  if (!moodFile || !fs.existsSync(moodFile)) {
    return {
      ok: true,
      available: false,
      file: moodFile || '',
      hint: '暂未找到 mood.json，请先开启心情影子模式并等待采样。',
    };
  }
  try {
    const data = JSON.parse(fs.readFileSync(moodFile, 'utf8'));
    const history = Array.isArray(data?.history) ? data.history : [];
    const avgOf = (key, fallback) => {
      const vals = history.map((h) => Number(h?.[key])).filter(Number.isFinite);
      if (!vals.length) return round3(fallback);
      return round3(vals.reduce((a, b) => a + b, 0) / vals.length);
    };
    const current = {
      v: round3(data?.v),
      e: round3(data?.e),
      w: round3(data?.w),
    };
    const avg = {
      v: avgOf('v', current.v),
      e: avgOf('e', current.e),
      w: avgOf('w', current.w),
    };
    const label = String(data?.label || '平静');
    const dayKey = String(data?.dayKey || '');
    const negCount = Number(data?.negCount) || 0;
    const updatedAt = Number(data?.updatedAt) || 0;
    const summaryText = `${dayKey || '今日'}心情「${label}」，当前 v=${current.v} / e=${current.e} / w=${current.w}，均值 v=${avg.v}（采样 ${history.length} 点，负向 ${negCount} 次）`;
    return {
      ok: true,
      available: true,
      dayKey,
      label,
      current,
      avg,
      samples: history.length,
      negCount,
      updatedAt,
      summaryText,
    };
  } catch (error) {
    return {
      ok: false,
      code: 'MOOD_DIGEST_READ_FAILED',
      error: String(error?.message ?? error),
      hint: '检查 state/mood.json 是否为合法 JSON。',
    };
  }
}

export async function activate(api) {
  const moodFile = resolveMoodFile(api);
  const initial = summarizeMoodFile(moodFile);
  const statusLine = initial.available
    ? initial.summaryText
    : (initial.hint || '暂无心情采样数据');

  api.registerTool({
    name: 'summary',
    description: '只读汇总当前角色的心情影子数据（v/e/w 均值、采样点数与最新标签）。',
    input: {
      verbose: { type: 'boolean', required: false, description: '是否附带文件路径信息' },
    },
    async handler(args) {
      const res = summarizeMoodFile(resolveMoodFile(api));
      if (!args?.verbose && res && typeof res === 'object') {
        const { file, ...rest } = res;
        return rest;
      }
      return res;
    },
  });

  api.registerCard({
    id: 'status',
    title: '心情摘要（扩展）',
    tab: 'developer',
    order: 45,
    html: `<p>${escapeHtml(statusLine)}</p><p class="muted">来源：mood-digest 只读扩展（工具 stellar_ext_mood-digest_summary）</p>`,
  });

  api.registerJob({
    id: 'refresh',
    everyMs: 3600000,
    run: () => {
      const snap = summarizeMoodFile(resolveMoodFile(api));
      api.log(snap.available ? snap.summaryText : (snap.hint || '暂无数据'));
    },
  });

  api.log('心情摘要扩展已激活');
}
