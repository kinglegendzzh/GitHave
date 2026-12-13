import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementation = await import(
  pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/ManagedAgentEnvironment.js')).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const digest = (character) => character.repeat(64)

function entry(cliId, character) {
  return {
    cliId,
    compatibilityMode: 'capability_probe',
    distributionPolicy: {
      packageName: cliId === 'claude' ? 'homebrew-cask/claude-code' : '@openai/codex',
      publisher: cliId === 'claude' ? 'Anthropic' : 'OpenAI',
      registry:
        cliId === 'claude' ? 'https://downloads.claude.ai' : 'https://registry.npmjs.org',
      provenancePrefix:
        cliId === 'claude' ? 'homebrew-cask:claude-code' : 'npm:@openai/codex'
    },
    supportedPlatforms: ['darwin-arm64'],
    probes: {
      version: {
        argv: ['--version'],
        outputRegex:
          cliId === 'claude'
            ? '^(?<version>(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)) \\(Claude Code\\)\\n?$'
            : '^codex-cli (?<version>(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*))\\n?$',
        outputStream: 'stdout',
        timeoutMs: 5_000,
        maxOutputBytes: 8_192
      },
      health: {
        argv: ['--help'],
        outputRegex: '^Usage: claude[\\s\\S]*Commands:[\\s\\S]*$',
        outputStream: 'stdout',
        timeoutMs: 10_000,
        maxOutputBytes: 1_048_576
      }
    },
    capabilities: [
      'managed_run',
      'session_continuity',
      'cancel',
      'tool_events',
      'cost',
      'skills',
      'verification'
    ].map((capabilityId) => ({ capabilityId, evidenceDigest: digest(character) })),
    adapterVersion: `paperclip-${cliId}-local-0.3.1`,
    sessionCodecVersion: `${cliId}-session-1`,
    testedAt: '2026-08-22T00:00:00.000Z',
    evidenceDigest: digest(character)
  }
}

function lock() {
  return {
    schemaVersion: 2,
    lockRevision: '2026-08-22',
    clis: { claude: entry('claude', 'a'), codex: entry('codex', 'b') }
  }
}

function compatibility(executablePath) {
  const binaryDigest = sha256(fs.readFileSync(executablePath))
  return {
    schemaVersion: 1,
    cliId: 'claude',
    exactVersion: '2.1.226',
    status: 'verified',
    capabilityStatus: 'verified',
    reason: null,
    executablePath,
    distribution: {
      packageName: 'homebrew-cask/claude-code',
      publisher: 'Anthropic',
      registry: 'https://downloads.claude.ai',
      provenance: 'homebrew-cask:claude-code@2.1.226',
      artifactDigest: binaryDigest
    },
    version: {
      exitCode: 0,
      signal: null,
      stdout: '2.1.226 (Claude Code)\n',
      stderr: ''
    },
    health: {
      exitCode: 0,
      signal: null,
      stdout: 'Usage: claude [options] [command]\nCommands:\n  help\n',
      stderr: ''
    }
  }
}

const binding = {
  runtimeManifestDigest: '1'.repeat(64),
  sourceLockDigest: '2'.repeat(64),
  generation: 7,
  expiresAt: 1_786_944_060_000
}
const expectedBinding = {
  runtimeManifestDigest: binding.runtimeManifestDigest,
  sourceLockDigest: binding.sourceLockDigest,
  generation: binding.generation
}

test('issues held authority for a capability-probed actual version and digest', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-capability-authority-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const destination = path.join(root, 'claude')
  fs.writeFileSync(destination, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const executablePath = fs.realpathSync(destination)
  const receipt = implementation.issueVerifiedManagedExecutableAuthority(
    {
      cliId: 'claude',
      compatibilityLock: lock(),
      compatibilityResult: compatibility(executablePath)
    },
    binding,
    { now: () => 1_786_944_000_000 }
  )
  const authority = implementation.consumeVerifiedManagedExecutableAuthorityReceipt(
    receipt,
    expectedBinding,
    { now: () => 1_786_944_001_000 }
  )
  assert.equal(authority.exactVersion, '2.1.226')
  assert.equal(authority.sha256, sha256(fs.readFileSync(executablePath)))
})

test('rejects a version or distribution that is not bound to the probed output', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-capability-authority-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const destination = path.join(root, 'claude')
  fs.writeFileSync(destination, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const executablePath = fs.realpathSync(destination)
  for (const mutate of [
    (value) => {
      value.exactVersion = '2.1.225'
    },
    (value) => {
      value.distribution.provenance = 'homebrew-cask:claude-code@2.1.225'
    },
    (value) => {
      value.distribution.artifactDigest = '0'.repeat(64)
    }
  ]) {
    const result = compatibility(executablePath)
    mutate(result)
    assert.throws(
      () =>
        implementation.issueVerifiedManagedExecutableAuthority(
          { cliId: 'claude', compatibilityLock: lock(), compatibilityResult: result },
          binding,
          { now: () => 1_786_944_000_000 }
        ),
      (error) =>
        error?.code === 'MANAGED_AGENT_LOCK_MISMATCH' ||
        error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_DRIFT'
    )
  }
})
