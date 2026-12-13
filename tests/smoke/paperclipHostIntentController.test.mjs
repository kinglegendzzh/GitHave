import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const componentPath = path.join(
  repositoryRoot,
  'src/renderer/src/views3/PaperclipWorkspaceHost.vue'
)
const source = fs.readFileSync(componentPath, 'utf8')
const script = source.match(/<script setup>([\s\S]*?)<\/script>/)?.[1] ?? ''

assert.match(
  script,
  /const\s+emit\s*=\s*defineEmits\s*\(\s*\[\s*['"]host-intent['"]\s*\]\s*\)/,
  'P6-04I RED: PaperclipWorkspaceHost.vue must implement the adjacent Host intent controller'
)

test('subscribes through the exact Shell API and retains the exact disposer', () => {
  assert.match(script, /typeof\s+shell\.onHostIntent\s*!==\s*['"]function['"]/)
  assert.match(script, /typeof\s+shell\.ackHostIntent\s*!==\s*['"]function['"]/)
  assert.match(
    script,
    /hostIntentDispose\s*=\s*window\.githavePaperclipShell\.onHostIntent\s*\(\s*receiveHostIntent\s*\)/
  )
  assert.match(script, /if\s*\(\s*typeof\s+hostIntentDispose\s*===\s*['"]function['"]\s*\)/)
  assert.match(script, /hostIntentDispose\s*\(\s*\)/)
  assert.match(script, /hostIntentDispose\s*=\s*null/)
})

test('accepts only six closed typed intents owned by the mounted generation', () => {
  assert.match(
    script,
    /const\s+HOST_INTENTS\s*=\s*new\s+Set\s*\(\s*\[[\s\S]*'terminal\.pending'[\s\S]*'file\.readonly'[\s\S]*'review\.open'[\s\S]*'tab\.focus'[\s\S]*'notify'[\s\S]*'tab\.state'[\s\S]*\]\s*\)/
  )
  assert.match(script, /intent\.instanceId\s*!==\s*instanceId/)
  assert.match(script, /intent\.generation\s*!==\s*activeGeneration\.value/)
  assert.match(script, /intent\.revision\s*<=\s*hostIntentRevision\.value/)
  assert.match(script, /handledHostEventIds\.has\s*\(\s*intent\.eventId\s*\)/)
  assert.match(script, /handledHostEventIds\.add\s*\(\s*intent\.eventId\s*\)/)
  assert.match(script, /HOST_INTENTS\.has\s*\(\s*intent\.intent\s*\)/)
  assert.doesNotMatch(script, /path|cwd|shellCommand|clickNonce|challengeId|nonce\s*:/i)
})

test('emits only a frozen typed projection and acknowledges the same owner', () => {
  assert.match(script, /const\s+typedIntent\s*=\s*freezeHostIntent\s*\(\s*intent\s*\)/)
  assert.match(script, /Object\.freeze\s*\(/)
  assert.match(script, /emit\s*\(\s*['"]host-intent['"]\s*,\s*typedIntent\s*\)/)
  assert.match(
    script,
    /window\.githavePaperclipShell\.ackHostIntent\s*\(\s*\{[\s\S]*eventId\s*:\s*typedIntent\.eventId[\s\S]*generation\s*:\s*typedIntent\.generation[\s\S]*instanceId\s*:\s*typedIntent\.instanceId[\s\S]*resultCode\s*:\s*['"]handled['"][\s\S]*\}\s*\)/
  )
  assert.doesNotMatch(script, /emit\s*\(\s*['"]host-intent['"]\s*,\s*intent\s*\)/)
})

test('binds generation after mount and unsubscribes before lifecycle disposal', () => {
  assert.match(script, /activeGeneration\.value\s*=\s*result\.generation/)
  const disposeFunction = script.match(
    /async\s+function\s+disposeWorkspace\s*\(\s*\)\s*\{([\s\S]*?)\n\}/
  )?.[1] ?? ''
  const unsubscribeIndex = disposeFunction.indexOf('hostIntentDispose()')
  const releaseIndex = disposeFunction.indexOf('releaseMountedInstance()')
  assert.ok(unsubscribeIndex >= 0 && releaseIndex > unsubscribeIndex)
  assert.match(
    script,
    /function\s+releaseMountedInstance\s*\(\s*\)[\s\S]*githavePaperclipShell\.dispose\s*\(/
  )
  assert.match(disposeFunction, /handledHostEventIds\.clear\s*\(\s*\)/)
})
