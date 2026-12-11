/* 她的心情 · 面板侧（影子模式）。
 * 运行期在插件仓库 src/mood.js；这里用 pluginImport 复用同一份模块，
 * 避免「面板算一套、桥接算另一套」。
 */
import { pluginImport } from './plugin-root.js'

const mod = await pluginImport('src/mood.js')

export function moodPanelSnapshot() {
  try {
    const snap = mod.moodSnapshot()
    return { ok: true, at: Date.now(), ...snap, defaults: mod.MOOD_DEFAULTS }
  } catch (e) {
    return {
      ok: false,
      code: 'MOOD_READ_FAILED',
      message: String((e && e.message) || e),
      hint: '看桥接日志；面板只读 state/mood.json，文件坏了会被当成默认值重建。',
      at: Date.now(),
    }
  }
}

export function saveMoodPanelConfig(patch = {}) {
  const out = mod.saveMoodConfig(patch)
  if (!out || !out.ok) {
    const err = new Error('心情配置写不进去（state/mood.json）')
    err.code = 'WRITE_FAILED'
    throw err
  }
  // 夹值也要说清楚：面板传了 9，存成 0.9，不告诉用户就是静默改数据。
  const clamped = mod.describeClamps(patch || {}, out.cfg)
  return {
    ok: true,
    clamped,
    hint: clamped.length
      ? '有 ' + clamped.length + ' 个值超出范围，已按边界保存：' +
        clamped.map((c) => c.field + ' ' + c.from + ' → ' + c.to).join('；')
      : '',
    ...moodPanelSnapshot()
  }
}

/** 把她拉回基线（面板测试用，不动历史曲线）。 */
export function resetMoodNow() {
  const now = Date.now()
  const st = mod.readMood(now)
  const base = st.cfg.baseline
  st.v = base.v
  st.e = base.e
  st.w = base.w
  st.updatedAt = now
  st.since = now
  st.history.push({ t: now, v: base.v, e: base.e, w: base.w })
  if (!mod.writeMood(st)) {
    const err = new Error('写 state/mood.json 失败')
    err.code = 'WRITE_FAILED'
    throw err
  }
  return { ok: true, ...moodPanelSnapshot() }
}
