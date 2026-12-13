import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildCoreAuthorityCandidate,
  buildEmbedBundle
} from '../../scripts/paperclip/build-embed.mjs'
import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-23.json'),
    'utf8'
  )
)
const candidateSourceLock = structuredClone(sourceLock)
candidateSourceLock.state = 'patching'
delete candidateSourceLock.anchorManifest
delete candidateSourceLock.coreAuthority
delete candidateSourceLock.skillImport

function makeFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-epoch23-authority-candidate-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const workspaceRoot = path.join(root, 'patched-source')
  const outputRoot = path.join(root, 'candidate')
  fs.mkdirSync(path.join(workspaceRoot, 'ui/src'), { recursive: true })
  fs.writeFileSync(path.join(workspaceRoot, 'ui/src/embed.tsx'), 'export const embed = true\n')
  return {
    outputRoot,
    patchedSource: {
      schemaVersion: 1,
      sourceLockDigest: canonicalSourceLockDigest(candidateSourceLock),
      status: 'verified',
      workspaceRoot
    },
    runner(invocation) {
      const configIndex = invocation.argv.indexOf('--config')
      const configSource = fs.readFileSync(invocation.argv[configIndex + 1], 'utf8')
      const outDirLiteral = /^\s*outDir:\s*("(?:[^"\\]|\\.)*"),$/m.exec(configSource)?.[1]
      assert.equal(typeof outDirLiteral, 'string')
      const buildRoot = JSON.parse(outDirLiteral)
      fs.mkdirSync(buildRoot, { recursive: true })
      fs.writeFileSync(
        path.join(buildRoot, 'paperclip-core.iife.js'),
        'var GitHavePaperclipCore=(()=>({mount(){return 1},unmount(){}}))();\n'
      )
      return { exitCode: 0, stderr: '', stdout: '' }
    }
  }
}

test('builds a non-release Core authority candidate from exact epoch23 patching authority', (t) => {
  const fixture = makeFixture(t)
  const report = buildCoreAuthorityCandidate({
    ...fixture,
    repositoryRoot,
    sourceLock: candidateSourceLock
  })

  assert.equal(report.status, 'authority_candidate_verified')
  assert.equal(report.manifest.sourceLockDigest, canonicalSourceLockDigest(candidateSourceLock))
  assert.throws(
    () =>
      buildEmbedBundle({
        ...fixture,
        outputRoot: `${fixture.outputRoot}-release`,
        repositoryRoot,
        sourceLock: candidateSourceLock
      }),
    (error) => error?.code === 'EMBED_BUILD_INPUT_INVALID'
  )
})
