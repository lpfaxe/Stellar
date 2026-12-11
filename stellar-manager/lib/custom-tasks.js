/* 她的自定义任务：控制台增删改 + 展示。
 * 运行期判断（到点没、今天触发过没）在插件仓库的 src/custom-tasks.js；
 * 这里用 pluginImport 复用同一份模块，避免「面板一套规则、调度器另一套」。
 */
import { pluginImport } from './plugin-root.js'

const mod = await pluginImport('src/custom-tasks.js')

export function customTasksSnapshot() {
  const at = Date.now()
  const items = mod.listCustomTasks({ now: at })
  return {
    ok: true,
    at,
    items,
    counts: {
      total: items.length,
      active: items.filter((i) => i.enabled && !i.doneAt).length,
      paused: items.filter((i) => !i.enabled).length,
      done: items.filter((i) => i.doneAt).length,
    },
    max: mod.MAX_TASKS,
  }
}

export function saveCustomTask(body = {}) {
  const item = mod.upsertCustomTask(body)
  return { item, tasks: customTasksSnapshot() }
}

export function deleteCustomTask(id) {
  mod.removeCustomTask(id)
  return { tasks: customTasksSnapshot() }
}

export function setCustomTaskEnabled(id, enabled) {
  mod.setCustomTaskEnabled(id, enabled)
  return { tasks: customTasksSnapshot() }
}
