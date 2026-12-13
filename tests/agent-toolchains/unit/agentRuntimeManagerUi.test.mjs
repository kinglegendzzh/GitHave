import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const component = fs.readFileSync(
  path.join(repositoryRoot, 'src/renderer/src/views3/AgentRuntimeManager.vue'),
  'utf8'
)
const router = fs.readFileSync(
  path.join(repositoryRoot, 'src/renderer/src/router/index.js'),
  'utf8'
)
const zh = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'src/renderer/src/i18n/locales/zh-CN/agent.json'),
    'utf8'
  )
)
const en = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'src/renderer/src/i18n/locales/en-US/agent.json'),
    'utf8'
  )
)

function leaves(value, prefix = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [prefix]
  return Object.entries(value).flatMap(([key, child]) =>
    leaves(child, prefix ? `${prefix}.${key}` : key)
  )
}

test('runtime manager exposes the complete fixed lifecycle and CC Switch surface', () => {
  assert.match(router, /path:\s*['"]\/agent-runtimes['"]/u)
  assert.match(router, /AgentRuntimeManager\.vue/u)
  assert.match(component, /githaveAgentToolchains\.list\(\)/u)
  assert.match(component, /githaveAgentToolchains\.mutate\(/u)
  assert.match(component, /githaveAgentToolchains\.readCcSwitch\(/u)
  assert.match(component, /githaveAgentToolchains\.mutateCcSwitch\(/u)
  assert.match(component, /props\.tool\.allowedActions\.map/u)
  assert.doesNotMatch(component, /allowedActions\.slice/u)
  assert.doesNotMatch(component, /(?:packageName|downloadUrl|executablePath|shellCommand)\s*:/u)
  for (const action of [
    'install',
    'login',
    'verify',
    'update',
    'rollback',
    'repair',
    'uninstall_preserve_data',
    'purge'
  ]) {
    assert.equal(typeof zh.runtime.actions[action], 'string')
    assert.equal(typeof en.runtime.actions[action], 'string')
  }
})

test('runtime manager locale trees remain exactly symmetric and cover every tool', () => {
  assert.deepEqual(leaves(zh.runtime).sort(), leaves(en.runtime).sort())
  for (const toolId of [
    'paperclip',
    'cc-switch',
    'codex',
    'claude',
    'opencode',
    'pi',
    'hermes',
    'deepseek-harness'
  ]) {
    assert.equal(typeof zh.runtime.tools[toolId]?.name, 'string')
    assert.equal(typeof en.runtime.tools[toolId]?.description, 'string')
  }
})

test('runtime manager has responsive, reduced-motion, loading, empty and error states', () => {
  assert.match(component, /@media \(max-width: 720px\)/u)
  assert.match(component, /@media \(prefers-reduced-motion: reduce\)/u)
  assert.match(component, /v-if="ccSwitchLoading"/u)
  assert.match(component, /v-if="errorCode"/u)
  assert.match(component, /rt-config__empty/u)
  assert.match(component, /role="status"/u)
  assert.match(component, /role="alert"/u)
})
