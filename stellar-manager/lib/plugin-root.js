/* 插件源码根（REPO）：控制台要读插件源码（memory-db / approvals / 价目表 / state-acl …）。
 *
 * 两种布局都真实存在：
 *   dev ：Robot/stellar（插件）+ Robot/stellar-manager（面板）——同级两棵树
 *   发布：仓库根就是插件 + 仓库根/stellar-manager（面板）
 * 所以不能写死 '../../stellar/src/...'；统一用 REPO（paths.js 按 src/bridge.js 探测）拼绝对路径再动态 import。
 * 以后面板里凡是要引用插件源码，都走这里。
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPO } from './paths.js'

export const PLUGIN_ROOT = REPO
export function pluginPath(...parts) { return path.join(REPO, ...parts) }
export function pluginUrl(...parts) { return pathToFileURL(pluginPath(...parts)).href }
export function pluginImport(...parts) { return import(pluginUrl(...parts)) }
