/**
 * QuickStart Hub 改造的端到端配线冒烟测试。
 *
 * 不启动 UI，但断言三个关键文件确实正确"接线"到 utils/quickstartHandoff，
 * 避免回归时 import 被误删 / 函数被绕开 / sessionStorage key 写成裸字符串等。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '../..')

function read(rel) {
  return readFileSync(resolve(ROOT, rel), 'utf8')
}

// ── QuickStartTimeline.vue ─────────────────────────────
test('QuickStartTimeline: import 了 buildHandoff / writeHandoff / isValidHandoffInput', () => {
  const src = read('src/renderer/src/views3/QuickStartTimeline.vue')
  assert.match(src, /from '\.\.\/utils\/quickstartHandoff'/)
  assert.match(src, /\bbuildHandoff\b/)
  assert.match(src, /\bwriteHandoff\b/)
  assert.match(src, /\bisValidHandoffInput\b/)
})

test('QuickStartTimeline: startNow 必须调 writeHandoff（不再用裸 sessionStorage.setItem）', () => {
  const src = read('src/renderer/src/views3/QuickStartTimeline.vue')
  // 不再有 sessionStorage.setItem('githave_quickstart_handoff', ...)
  assert.doesNotMatch(src, /sessionStorage\.setItem\(\s*['"]githave_quickstart_handoff/)
  // startNow 函数体内必须调用 writeHandoff(payload)
  const startNowMatch = src.match(/function startNow\([^)]*\)\s*{[\s\S]+?\n}/)
  assert.ok(startNowMatch, 'startNow 函数应存在')
  assert.match(startNowMatch[0], /writeHandoff\s*\(\s*payload\s*\)/)
  assert.match(startNowMatch[0], /buildHandoff\s*\(/)
})

test('QuickStartTimeline: 已删除 "配置模型" 副 CTA（不再出现配置模型按钮）', () => {
  const src = read('src/renderer/src/views3/QuickStartTimeline.vue')
  // 旧文案 "配置模型" 不应再作为 hero CTA 出现
  // 注意 hub 区域有 "AI 待启用" / "AI 已就绪" chip，不算 CTA
  const heroBlock = src.match(/qs-hero-actions[\s\S]*?qs-scroll-hint/)
  assert.ok(heroBlock, 'qs-hero-actions block 应存在')
  assert.doesNotMatch(heroBlock[0], /配置模型/)
})

test('QuickStartTimeline: Hub 区域 4 个核心 DOM 锚点都在', () => {
  const src = read('src/renderer/src/views3/QuickStartTimeline.vue')
  assert.match(src, /id="hub-section"/)
  assert.match(src, /class="qs-env-bar/)
  assert.match(src, /class="qs-dropzone/)
  assert.match(src, /class="qs-modes/)
  assert.match(src, /class="qs-hub-cta/)
})

test('QuickStartTimeline: 主 CTA 用 scrollToHub 而非跳 /repo', () => {
  const src = read('src/renderer/src/views3/QuickStartTimeline.vue')
  // hero 主 CTA 应是 scrollToHub
  const heroPrimary = src.match(/qs-btn-primary[\s\S]*?<\/button>/)
  assert.ok(heroPrimary, 'hero 主按钮应存在')
  assert.match(heroPrimary[0], /@click="scrollToHub"/)
})

test('QuickStartTimeline: dropzone 拖拽走 webUtils.getPathForFile', () => {
  const src = read('src/renderer/src/views3/QuickStartTimeline.vue')
  assert.match(src, /onDropFolder/)
  assert.match(src, /window\??\.electron\??\.getPathForFile/)
})

// ── CodeRepoManagement.vue ─────────────────────────────
test('CodeRepoManagement: import readAndConsumeHandoff + extractDirName', () => {
  const src = read('src/renderer/src/views3/CodeRepoManagement.vue')
  assert.match(src, /from '\.\.\/utils\/quickstartHandoff'/)
  assert.match(src, /\breadAndConsumeHandoff\b/)
  assert.match(src, /\bextractDirName\b/)
})

test('CodeRepoManagement: onMounted 调 consumeQuickStartHandoff', () => {
  const src = read('src/renderer/src/views3/CodeRepoManagement.vue')
  assert.match(src, /function consumeQuickStartHandoff/)
  // onMounted 后 nextTick 调用
  assert.match(src, /onMounted\([\s\S]*?nextTick\(consumeQuickStartHandoff\)/)
})

test('CodeRepoManagement: 不再用裸 sessionStorage 字符串 key', () => {
  const src = read('src/renderer/src/views3/CodeRepoManagement.vue')
  assert.doesNotMatch(src, /sessionStorage\.(getItem|removeItem)\(\s*['"]githave_quickstart_handoff/)
})

// ── SpaceLensV2.vue ────────────────────────────────────
test('SpaceLensV2: import readAndConsumeHandoff + writeHandoff', () => {
  const src = read('src/renderer/src/views3/SpaceLensV2.vue')
  assert.match(src, /from '\.\.\/utils\/quickstartHandoff'/)
  assert.match(src, /\breadAndConsumeHandoff\b/)
  assert.match(src, /\bwriteHandoff\b/)
})

test('SpaceLensV2: url 类 handoff 回写让 /repo 接管', () => {
  const src = read('src/renderer/src/views3/SpaceLensV2.vue')
  // 期待逻辑：if (payload.kind !== 'local') { writeHandoff(payload); return false }
  const fn = src.match(/async function consumeQuickStartHandoff[\s\S]+?\n}/)
  assert.ok(fn, 'consumeQuickStartHandoff 应存在')
  assert.match(fn[0], /payload\.kind\s*!==\s*['"]local['"]/)
  assert.match(fn[0], /writeHandoff\(\s*payload\s*\)/)
})

test('SpaceLensV2: handoff 命中后调 store.triggerScan', () => {
  const src = read('src/renderer/src/views3/SpaceLensV2.vue')
  assert.match(src, /store\.triggerScan\(\s*\{\s*fullScan/)
})

// ── preload bridge ─────────────────────────────────────
test('preload: 暴露了 getPathForFile（Electron 32+ 必需）', () => {
  const src = read('src/preload/index.js')
  assert.match(src, /getPathForFile/)
  assert.match(src, /webUtils/)
})

// ── utils 模块导出契约 ─────────────────────────────────
test('quickstartHandoff: 6 个公共导出齐全', async () => {
  const mod = await import(
    'file://' + resolve(ROOT, 'src/renderer/src/utils/quickstartHandoff.js')
  )
  for (const name of [
    'isGitUrl',
    'extractRepoName',
    'extractDirName',
    'buildHandoff',
    'normalizeMode',
    'isValidHandoffInput',
    'isHandoffExpired',
    'isHandoffShapeValid',
    'writeHandoff',
    'readAndConsumeHandoff'
  ]) {
    assert.equal(typeof mod[name], 'function', `export ${name} 应为函数`)
  }
})
