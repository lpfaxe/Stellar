#!/usr/bin/env node
// 一条命令把当前仓库同步到 GitHub：生成清单 → 校验 → 隐私扫描 → 推 main → 打 tag → 建/更新 Release。
//
// 用法：
//   node scripts/sync-github.mjs                  # 走完整流程
//   node scripts/sync-github.mjs --dry-run        # 只打印计划，不动远端
//   node scripts/sync-github.mjs --no-release     # 只推 main + tag，不碰 Release
//   node scripts/sync-github.mjs --notes <文件>   # Release 说明用指定文件（默认取 CHANGELOG 对应段）
//
// 前置：本机已配好 Git 凭据（.tools/git-credential-stellar.mjs 或 git credential manager），
//       Release 需要 GitHub CLI（gh）在 PATH 或 .tools/bin/gh.exe，或设 GH_BIN。
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const flag = (n) => argv.includes(n)
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d }
const DRY = flag('--dry-run')
const NO_RELEASE = flag('--no-release')

const run = (cmd, args, extra = {}) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...extra })
const ok = (r) => r.status === 0
const say = (s) => console.log(s)
const fail = (s, hint) => { console.error('\n❌ ' + s); if (hint) console.error('   下一步：' + hint); process.exit(1) }
const git = (...a) => run('git', a)

// 1) 版本与工作区
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const version = pkg.version
const tag = 'v' + version
say('版本：' + version + '（tag ' + tag + '）')

const status = git('status', '--porcelain')
if (!ok(status)) fail('git status 读取失败', '确认这是 git 仓库、git 可用')
if (status.stdout.trim()) {
  say('\n工作区有未提交的改动：')
  say(status.stdout.trim().split('\n').slice(0, 15).join('\n'))
  fail('工作区不干净，拒绝发布', '先提交（只 add 自己的文件，别用 git add -A），或 git stash 后重跑')
}

// 2) 清单
say('\n[1/6] 重新生成安装清单…')
if (!DRY) {
  const m = run(process.execPath, ['scripts/release-manifest.mjs'])
  if (!ok(m)) fail('清单生成失败：' + (m.stderr || m.stdout).slice(0, 400), '看 scripts/release-manifest.mjs 输出')
  say(m.stdout.trim().split('\n').pop())
  const changed = git('status', '--porcelain', '--', 'release/install-manifest.json').stdout.trim()
  if (changed) {
    git('add', '--', 'release/install-manifest.json')
    const c = git('commit', '-m', 'release: 重新生成安装清单（' + version + '）')
    if (!ok(c)) fail('清单提交失败', c.stderr.slice(0, 300))
    say('清单有变化，已提交')
  } else say('清单无变化')
}

// 3) 门禁
say('\n[2/6] 清单与 HEAD 逐字节校验…')
const v = run(process.execPath, ['scripts/release-manifest.mjs', '--verify-ref', 'HEAD'])
if (!ok(v) || !/问题 0 个/.test(v.stdout)) fail('清单与 HEAD 不一致：' + (v.stdout || v.stderr).slice(-500), '按 docs/RELEASE.md 顺序重生成清单后再试')
say('✅ 问题 0 个')

say('\n[3/6] 隐私扫描…')
const ps = run(process.execPath, ['scripts/privacy-scan.mjs', '--strict'])
if (!ok(ps) || !/未发现敏感信息/.test(ps.stdout)) fail('隐私扫描有命中：\n' + (ps.stdout || ps.stderr).slice(-800), '逐条确认是真泄露还是误报；误报进 scripts/privacy-rules.json，真泄露改成占位符')
say('✅ 未发现敏感信息')

if (DRY) { say('\n（dry-run 到此为止，未推送）'); process.exit(0) }

// 4) 推 main
say('\n[4/6] 推送 main…')
const push = git('push', 'origin', 'main')
if (!ok(push)) fail('推送 main 失败：' + (push.stderr || push.stdout).slice(-500), '检查凭据：git ls-remote origin；或重配 .tools/git-credential-stellar.mjs')
say('✅ main 已推送')

// 5) tag
say('\n[5/6] 标签 ' + tag + '…')
const hasTag = ok(git('rev-parse', '-q', '--verify', 'refs/tags/' + tag))
if (hasTag) {
  const at = git('rev-list', '-n', '1', tag).stdout.trim()
  const head = git('rev-parse', 'HEAD').stdout.trim()
  if (at !== head) fail('标签 ' + tag + ' 已存在且指向 ' + at.slice(0, 7) + '，不是当前 HEAD ' + head.slice(0, 7), '发新版本请先 node scripts/version.mjs bump patch/minor，再重跑')
  say('标签已存在且指向 HEAD，跳过')
} else {
  const t = git('tag', '-a', tag, '-m', 'Stellar ' + version)
  if (!ok(t)) fail('打标签失败：' + t.stderr.slice(0, 300), '手动 git tag -a ' + tag)
  const tp = git('push', 'origin', tag)
  if (!ok(tp)) fail('推标签失败：' + (tp.stderr || tp.stdout).slice(-400), '稍后手动 git push origin ' + tag)
  say('✅ 标签已推')
}

if (NO_RELEASE) { say('\n（--no-release：跳过 Release）'); process.exit(0) }

// 6) Release
say('\n[6/6] Release ' + tag + '…')
const ghCandidates = [process.env.GH_BIN, path.join(ROOT, '.tools', 'bin', 'gh.exe'), 'gh'].filter(Boolean)
const gh = ghCandidates.find((p) => { const r = run(p, ['--version']); return ok(r) })
if (!gh) fail('找不到 GitHub CLI', '把 gh.exe 放到 .tools/bin/gh.exe，或设 GH_BIN=<gh 路径>，或手动在网页建 Release')
say('gh: ' + gh)

// Release 说明
let notesFile = opt('--notes', '')
let notesGenerated = false
if (!notesFile) {
  const cl = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
  const start = cl.indexOf('## [' + version + ']')
  if (start < 0) fail('CHANGELOG 里没有 ' + version + ' 段', '先补 CHANGELOG 再发版')
  const rest = cl.slice(start + 5)
  const nextRel = rest.indexOf('\n## [')
  // 用系统临时目录，别在仓库里留东西（否则下次 git status 不干净，脚本自己会拒绝发布）
  notesFile = path.join(os.tmpdir(), 'stellar-release-notes-' + version + '.md')
  fs.writeFileSync(notesFile, cl.slice(start, start + 5 + nextRel).trim() + '\n')
  notesGenerated = true
}
// 每次都重建：dist/ 里的旧 exe 可能还是上一个版本的载荷，直接传会把旧包当新版本发出去（1.5.0 → 1.5.1 踩过）。
const exe = path.join(ROOT, 'dist', 'Stellar.exe')
say('构建 dist/Stellar.exe（载荷含当前提交）…')
const b = run(process.execPath, ['scripts/build-windows-exe.mjs'])
if (!ok(b)) fail('构建 Stellar.exe 失败：' + (b.stderr || b.stdout).slice(-400), 'node scripts/build-windows-exe.mjs 单独跑一遍看报错')
say('✅ ' + path.relative(ROOT, exe) + ' ' + fs.statSync(exe).size + ' 字节')

const env = { ...process.env }
if (!env.GH_TOKEN && !env.GITHUB_TOKEN) {
  const cf = spawnSync('git', ['credential', 'fill'], { cwd: ROOT, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' })
  const m = /^password=(.+)$/m.exec(cf.stdout || '')
  if (!m) fail('拿不到 GitHub token', '配置 .tools/git-credential-stellar.mjs 后重试，或设 GH_TOKEN')
  env.GH_TOKEN = m[1].trim()
}
const view = spawnSync(gh, ['release', 'view', tag], { cwd: ROOT, encoding: 'utf8', env })
if (view.status === 0) {
  say('Release 已存在，追加/覆盖资产')
  const up = spawnSync(gh, ['release', 'upload', tag, exe, '--clobber'], { cwd: ROOT, encoding: 'utf8', env })
  if (up.status !== 0) fail('上传资产失败：' + (up.stderr || up.stdout).slice(-400), '到 Release 页面手动上传 dist/Stellar.exe')
} else {
  const cr = spawnSync(gh, ['release', 'create', tag, exe, '--title', 'Stellar ' + version, '--notes-file', notesFile, '--latest'], { cwd: ROOT, encoding: 'utf8', env })
  if (cr.status !== 0) fail('建 Release 失败：' + (cr.stderr || cr.stdout).slice(-500), '到 https://github.com/lpfaxe/Stellar/releases/new?tag=' + tag + ' 手动建')
  say(cr.stdout.trim())
}

if (notesGenerated) { try { fs.rmSync(notesFile, { force: true }) } catch { /* 清不掉无所谓，在系统临时目录 */ } }

// 收尾：远端清单再验一次
say('\n[*] 远端清单校验…')
git('fetch', '--tags', '--quiet')
const rv = run(process.execPath, ['scripts/release-manifest.mjs', '--verify-ref', 'origin/main'])
if (!ok(rv) || !/问题 0 个/.test(rv.stdout)) fail('远端清单不一致：' + (rv.stdout || rv.stderr).slice(-400), '补一个只改清单的提交（不要 force push）再推')
say('\n🎉 ' + tag + ' 已同步：main、tag、Release、清单全部一致')
