import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { validateCoreAuthorityEvidence } from '../../scripts/paperclip/verify-source-lock.mjs'

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

test('epoch15 complete authority binds every Core artifact and recomputes coverage evidence', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch15-authority-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))

  const kinds = [
    'iife',
    'stylesheet',
    'profile',
    'operation-catalog',
    'operation-schema-registry',
    'projector',
    'ui-callsite-closure',
    'server-route-closure',
    'sbom',
    'license'
  ]
  const artifacts = kinds.map((kind) => {
    const relative = `authority/${kind}.json`
    const bytes = Buffer.from(`${kind}\n`)
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
    fs.writeFileSync(path.join(root, relative), bytes)
    return { kind, path: relative, sha256: sha256(bytes) }
  })
  const coverageEvidence = {
    schemaVersion: 1,
    serverRoutes: ['http:get:/companies/{companyId}/issues'],
    uiCallsites: ['api:issues.list']
  }
  const coverageBytes = Buffer.from(`${JSON.stringify(coverageEvidence)}\n`)
  fs.writeFileSync(path.join(root, 'authority/coverage.json'), coverageBytes)
  const manifest = {
    schemaVersion: 1,
    sourceTree: '43c60f4c1a0b1610070ce407addbed2482d9ee68',
    coverageEvidence: {
      path: 'authority/coverage.json',
      sha256: sha256(coverageBytes)
    },
    artifacts
  }
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`)
  fs.writeFileSync(path.join(root, 'authority/core-authority.json'), manifestBytes)
  const record = {
    path: 'authority/core-authority.json',
    sha256: sha256(manifestBytes)
  }

  assert.deepEqual(
    validateCoreAuthorityEvidence({
      expectedCoverageDigest: sha256(coverageBytes),
      record,
      repositoryRoot: root
    }),
    { artifactCount: 10, coverageEvidenceDigest: sha256(coverageBytes) }
  )

  const drifted = Buffer.from('drift\n')
  fs.writeFileSync(path.join(root, 'authority/projector.json'), drifted)
  assert.throws(
    () =>
      validateCoreAuthorityEvidence({
        expectedCoverageDigest: sha256(coverageBytes),
        record,
        repositoryRoot: root
      }),
    (error) => error?.code === 'CORE_AUTHORITY_EVIDENCE_MISMATCH'
  )
})
