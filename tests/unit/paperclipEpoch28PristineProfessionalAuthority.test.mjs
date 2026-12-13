import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  createProductionBuildPlan,
  createRuntimeSourceProfiles
} from '../../scripts/paperclip/runtime-source-profiles.mjs'
import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'
import { archiveRoot } from './paperclipArchive.test.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const sourceLockPath = 'vendor/paperclip/source-locks/epoch-28.json'
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, sourceLockPath), 'utf8')
)

test('separates the patched embedded source from the zero-patch pristine professional source', () => {
  verifyProfiles(archiveRoot(28), sourceLockPath, sourceLock)
  const activePath = 'vendor/paperclip/source-locks/epoch-30.json'
  const active = JSON.parse(fs.readFileSync(path.join(repositoryRoot, activePath), 'utf8'))
  assert.equal(active.lockEpoch, 30)
  assert.equal(active.patches.length, 47)
  assert.deepEqual(active.patches.slice(0, -2), sourceLock.patches)
  assert.deepEqual(active.pristine, sourceLock.pristine)
  verifyProfiles(repositoryRoot, activePath, active)
})

function verifyProfiles(repositoryRoot, sourceLockPath, sourceLock) {
  const profiles = createRuntimeSourceProfiles({
    repositoryRoot,
    sourceLock,
    sourceLockPath
  })

  assert.equal(profiles.schemaVersion, 1)
  assert.equal(profiles.sourceLockDigest, canonicalSourceLockDigest(sourceLock))
  assert.equal(profiles.embedded.id, 'embedded-simple-v1')
  assert.equal(profiles.embedded.sourceRoot, path.join(repositoryRoot, 'vendor/paperclip/upstream'))
  assert.deepEqual(profiles.embedded.patchRecords, sourceLock.patches)
  assert.equal(profiles.professional.id, 'professional-native-web-v1')
  assert.equal(profiles.professional.sourceRoot, path.join(repositoryRoot, 'vendor/paperclip/upstream'))
  assert.equal(profiles.professional.pristineDigest, sourceLock.pristine.digest)
  assert.equal(
    profiles.professional.pristineFileManifestSha256,
    sourceLock.pristine.fileManifestSha256
  )
  assert.deepEqual(profiles.professional.patchRecords, [])
  assert.equal(Object.isFrozen(profiles.professional.patchRecords), true)
  assert.equal(Object.isFrozen(profiles.professional), true)
  assert.equal(Object.isFrozen(profiles), true)
}

test('builds server and embedded UI from patched source but full Web UI from pristine source', () => {
  assert.deepEqual(
    createProductionBuildPlan({
      embeddedWorkspaceRoot: '/external/patched',
      professionalWorkspaceRoot: '/external/pristine'
    }),
    {
      embeddedPreflight: [
        '--dir',
        '/external/patched',
        'run',
        'preflight:workspace-links'
      ],
      professionalPreflight: [
        '--dir',
        '/external/pristine',
        'run',
        'preflight:workspace-links'
      ],
      professionalUi: [
        '--dir',
        '/external/pristine',
        '--filter',
        '@paperclipai/ui',
        'run',
        'build'
      ],
      server: [
        '--dir',
        '/external/patched',
        '--filter',
        '@paperclipai/server...',
        'run',
        'build'
      ]
    }
  )
})

test('keeps pristine root selectors and excludes the embedded theme bridge from professional authority', () => {
  const pristineCss = fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/upstream/ui/src/index.css'),
    'utf8'
  )
  const embeddedThemePatch = fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/patches/1020-embedded-theme-bridge.patch'),
    'utf8'
  )

  assert.match(pristineCss, /^:root\s*\{/mu)
  assert.match(pristineCss, /^\.dark\s*\{/mu)
  assert.match(pristineCss, /--radius:\s*0\.5rem/u)
  assert.match(embeddedThemePatch, /\.githave-paperclip-root\[data-paperclip-theme=/u)
  assert.doesNotMatch(pristineCss, /\.githave-paperclip-root/u)
})

test('wires the assembler to two workspaces and publishes pristine UI beside the server', () => {
  const assembler = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/assemble-runtime.mjs'),
    'utf8'
  )
  const candidateBuilder = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/build-epoch28-authority-candidate.mjs'),
    'utf8'
  )

  assert.match(assembler, /embeddedWorkspaceRoot/u)
  assert.match(assembler, /professionalWorkspaceRoot/u)
  assert.match(assembler, /professional-native-web-v1/u)
  assert.match(assembler, /server\/ui-dist/u)
  assert.match(candidateBuilder, /pristine-source/u)
  assert.doesNotMatch(
    assembler,
    /const uiDist = path\.join\(workspaceRoot, 'ui', 'dist'\)/u
  )
})
