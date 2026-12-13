import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '../../..')
const component = fs.readFileSync(
  path.join(root, 'src/renderer/src/views3/AgentFlowWorkspace.vue'),
  'utf8'
)
const router = fs.readFileSync(path.join(root, 'src/renderer/src/router/index.js'), 'utf8')
const layout = fs.readFileSync(
  path.join(root, 'src/renderer/src/components/MainLayout.vue'),
  'utf8'
)
const host = fs.readFileSync(
  path.join(root, 'src/renderer/src/views3/PaperclipWorkspaceHost.vue'),
  'utf8'
)
const zh = JSON.parse(
  fs.readFileSync(path.join(root, 'src/renderer/src/i18n/locales/zh-CN/agent.json'), 'utf8')
)
const en = JSON.parse(
  fs.readFileSync(path.join(root, 'src/renderer/src/i18n/locales/en-US/agent.json'), 'utf8')
)

function leaves(value, prefix = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [prefix]
  return Object.entries(value).flatMap(([key, child]) =>
    leaves(child, prefix ? `${prefix}.${key}` : key)
  )
}

test('ships a guided repository-to-Paperclip route and a real infinite-canvas substrate', () => {
  assert.match(router, /path:\s*['"]\/agent-flow['"]/u)
  assert.match(router, /query:\s*\{\s*mode:\s*['"]canvas['"]\s*\}/u)
  assert.doesNotMatch(layout, /to:\s*['"]\/agent-flow['"]/u)
  assert.match(host, /<AgentFlowWorkspace embedded/u)
  assert.match(host, /value="canvas"/u)
  assert.match(component, /<VueFlow/u)
  assert.match(component, /useVueFlow/u)
  assert.match(component, /fit-view-on-init/u)
  assert.match(component, /getAgentGraph/u)
  assert.match(component, /saveAgentGraph/u)
  assert.match(component, /runAgentGraph/u)
  assert.match(component, /importPlanPackage/u)
  assert.match(component, /importWayfinderTickets/u)
  assert.match(component, /exportPlanPackage/u)
  assert.match(component, /@connect="connectNodes"/u)
  assert.match(component, /nodes-connectable="true"/u)
  assert.match(component, /openCreateNode/u)
  assert.match(component, /openRuntimes/u)
  assert.match(component, /openIndex/u)
  assert.doesNotMatch(component, /(?:executablePath|shellCommand|downloadUrl)\s*:/u)
})

test('keeps the complete workflow locale tree symmetric and removes mixed-language edge labels', () => {
  assert.deepEqual(leaves(zh.workflow).sort(), leaves(en.workflow).sort())
  for (const label of ['RepositoryRef', 'IndexSnapshot', 'TaskEnvelope', 'GovernanceReceipt']) {
    assert.doesNotMatch(component, new RegExp(`>${label}<`, 'u'))
  }
})

test('includes responsive and reduced-motion states', () => {
  assert.match(component, /@media\s*\(max-width:\s*1050px\)/u)
  assert.match(component, /@media\s*\(max-width:\s*820px\)/u)
  assert.match(component, /@media\s*\(prefers-reduced-motion:\s*reduce\)/u)
  assert.match(component, /role="alert"/u)
  assert.match(component, /class="skeleton-stack"/u)
})
