import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessor = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-23.json'), 'utf8')
)
const patchRelativePath = 'vendor/paperclip/patches/1030-embedded-production-core.patch'

function applyPatch(root, relativePath) {
  const result = spawnSync(
    'git',
    ['apply', '--whitespace=nowarn', path.join(repositoryRoot, relativePath)],
    { cwd: root, encoding: 'utf8', shell: false }
  )
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(relativePath)}: ${result.stderr || result.stdout}`
  )
}

test('epoch24 exposes only exact production Core actions', (t) => {
  const patchPath = path.join(repositoryRoot, patchRelativePath)
  assert.equal(
    fs.existsSync(patchPath),
    true,
    'T062 RED: 1030 embedded production Core patch does not exist'
  )

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch24-core-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const record of predecessor.patches) applyPatch(scratchRoot, record.file)
  applyPatch(scratchRoot, patchRelativePath)

  const read = (relativePath) => fs.readFileSync(path.join(scratchRoot, relativePath), 'utf8')
  const detail = read('ui/src/embed/EmbeddedCoreEntityDetail.tsx')
  const newAgentDialog = read('ui/src/components/NewAgentDialog.tsx')
  const membershipAction = read('ui/src/components/MembershipAction.tsx')
  const starToggle = read('ui/src/components/StarToggle.tsx')
  assert.doesNotMatch(detail, /<EmbeddedUnsupportedCapability\s*\/>/)
  assert.match(detail, /projectsApi\.update\(/)
  assert.match(detail, /issuesApi\.list\(/)
  assert.match(detail, /agentsApi\.update\(/)
  assert.match(newAgentDialog, /agentsApi\.create\(/)
  assert.match(detail, /agentsApi\.pause\(/)
  assert.match(detail, /agentsApi\.resume\(/)
  assert.match(detail, /agentsApi\.wakeup\(/)
  assert.match(detail, /data-paperclip-production-core="true"/)

  for (const source of [membershipAction, starToggle]) {
    assert.match(source, /useEmbeddedCapabilityProfile\(\)/)
    assert.match(source, /if \(profile\) return null/)
  }

  const operationIds = [
    'paperclip.embedded.projects.update.v2',
    'paperclip.embedded.agents.create.v2',
    'paperclip.embedded.agents.update.v2',
    'paperclip.embedded.agents.pause.v2',
    'paperclip.embedded.agents.resume.v2',
    'paperclip.embedded.agents.wakeup.v2'
  ]
  const catalog = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
  )
  const schemas = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
  )
  const operations = new Map(catalog.operations.map((record) => [record.operationId, record]))
  for (const operationId of operationIds) {
    const operation = operations.get(operationId)
    assert.ok(operation, `${operationId} is not locked`)
    assert.equal(operation.sideEffect, 'mutating')
    assert.ok(schemas.definitions[operation.requestSchemaId])
    assert.ok(schemas.definitions[operation.responseSchemaId])
  }

  const lock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-24.json'), 'utf8')
  )
  assert.equal(lock.schemaVersion, 24)
  assert.equal(lock.lockEpoch, 24)
})
