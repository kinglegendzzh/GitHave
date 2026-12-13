import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/ManagedAgentEnvironment.js'
)
const lock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-agent-cli.lock.json'), 'utf8')
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P5-04 RED: ManagedAgentEnvironment.js must implement the adjacent GREEN'
)

const { evaluateManagedAgentEnvironment } = await import(pathToFileURL(implementationPath).href)

function observedVersion(cliId) {
  return cliId === 'claude' ? '2.1.226' : '0.145.0'
}

function observedDistribution(cliId) {
  const policy = lock.clis[cliId].distributionPolicy
  return {
    packageName: policy.packageName,
    publisher: policy.publisher,
    registry: policy.registry,
    provenance: `${policy.provenancePrefix}@${observedVersion(cliId)}`,
    artifactDigest: cliId === 'claude' ? 'c'.repeat(64) : 'd'.repeat(64)
  }
}

function probeReceipt(cliId, status = 'verified') {
  if (status === 'external_prerequisite') {
    return {
      schemaVersion: 1,
      cliId,
      exactVersion: null,
      status,
      capabilityStatus: 'unknown',
      reason: 'version_probe_failed',
      executablePath: `/opt/verified/${cliId}`,
      distribution: observedDistribution(cliId),
      version: { exitCode: 137, signal: null, stdout: '', stderr: '' },
      health: null
    }
  }
  if (status === 'unsupported') {
    return {
      schemaVersion: 1,
      cliId,
      exactVersion: null,
      status,
      capabilityStatus: 'unsupported',
      reason: 'platform_unsupported',
      executablePath: null,
      distribution: null,
      version: null,
      health: null
    }
  }
  return {
    schemaVersion: 1,
    cliId,
    exactVersion: observedVersion(cliId),
    status: 'verified',
    capabilityStatus: 'verified',
    reason: null,
    executablePath: `/opt/verified/${cliId}`,
    distribution: observedDistribution(cliId),
    version: {
      exitCode: 0,
      signal: null,
      stdout: cliId === 'claude'
        ? `${observedVersion(cliId)} (Claude Code)\n`
        : `codex-cli ${observedVersion(cliId)}\n`,
      stderr: ''
    },
    health: {
      exitCode: 0,
      signal: null,
      stdout: cliId === 'claude'
        ? 'Usage: claude [options] [command] [prompt]\nOptions:\n  --tools <tools...>\n  --disallowedTools <tools...>\nCommands:\nupdate|upgrade\n'
        : 'Codex CLI\nUsage: codex [OPTIONS]\n',
      stderr: ''
    }
  }
}

function integrationEvidence(value = true) {
  return {
    environment: value,
    run: value,
    sessionContinuity: value,
    cancel: value,
    failure: value,
    toolEvents: value,
    cost: value,
    skills: value,
    verification: value
  }
}

function safePolicy() {
  return {
    executionMode: 'managed',
    workspaceStrategy: 'git_worktree',
    permissionPolicy: {
      claudeDangerouslySkipPermissions: false,
      codexBypassApprovalsAndSandbox: false,
      acpApproveAll: false,
      nonInteractive: 'deny',
      boardChat: false,
      hand: false
    }
  }
}

function input(cliId = 'claude') {
  return {
    cliId,
    compatibilityLock: structuredClone(lock),
    compatibilityResult: probeReceipt(cliId),
    authentication: {
      status: 'authenticated',
      evidenceDigest: cliId === 'claude' ? 'a'.repeat(64) : 'b'.repeat(64)
    },
    executionPolicy: safePolicy(),
    integrationEvidence: integrationEvidence(true)
  }
}

test('requires exact compatibility, authentication and complete evidence for verified', () => {
  for (const cliId of ['claude', 'codex']) {
    const result = evaluateManagedAgentEnvironment(input(cliId))
    assert.deepEqual(result, {
      schemaVersion: 1,
      cliId,
      status: 'verified',
      capabilityStatus: 'verified',
      reason: null,
      executionMode: 'managed',
      workspaceStrategy: 'git_worktree',
      permissionPolicy: safePolicy().permissionPolicy
    })
    assert.equal(Object.isFrozen(result), true)
    assert.equal(Object.isFrozen(result.permissionPolicy), true)
  }
})

test('reports external prerequisite and unsupported without optimistic downgrade', () => {
  const external = input('codex')
  external.compatibilityResult = probeReceipt('codex', 'external_prerequisite')
  const externalResult = evaluateManagedAgentEnvironment(external)
  assert.equal(externalResult.status, 'external_prerequisite')
  assert.equal(externalResult.capabilityStatus, 'unknown')
  assert.equal(externalResult.reason, 'version_probe_failed')

  const unauthenticated = input('claude')
  unauthenticated.authentication = {
    status: 'external_prerequisite',
    evidenceDigest: null
  }
  const authResult = evaluateManagedAgentEnvironment(unauthenticated)
  assert.equal(authResult.status, 'external_prerequisite')
  assert.equal(authResult.capabilityStatus, 'unknown')
  assert.equal(authResult.reason, 'authentication_missing')

  const unsupported = input('claude')
  unsupported.compatibilityResult = probeReceipt('claude', 'unsupported')
  const unsupportedResult = evaluateManagedAgentEnvironment(unsupported)
  assert.equal(unsupportedResult.status, 'unsupported')
  assert.equal(unsupportedResult.capabilityStatus, 'unsupported')
  assert.equal(unsupportedResult.reason, 'platform_unsupported')
})

test('keeps a safe compatible environment partial until every integration fact is true', () => {
  const candidate = input('claude')
  candidate.integrationEvidence.cost = false
  const result = evaluateManagedAgentEnvironment(candidate)
  assert.equal(result.status, 'partial')
  assert.equal(result.capabilityStatus, 'partial')
  assert.equal(result.reason, 'integration_evidence_incomplete')
})

test('rejects unsafe execution mode, workspace strategy and permission defaults', () => {
  const mutations = [
    (candidate) => { candidate.executionPolicy.executionMode = 'direct' },
    (candidate) => { candidate.executionPolicy.workspaceStrategy = 'directory' },
    (candidate) => {
      candidate.executionPolicy.permissionPolicy.claudeDangerouslySkipPermissions = true
    },
    (candidate) => {
      candidate.executionPolicy.permissionPolicy.codexBypassApprovalsAndSandbox = true
    },
    (candidate) => { candidate.executionPolicy.permissionPolicy.acpApproveAll = true },
    (candidate) => { candidate.executionPolicy.permissionPolicy.nonInteractive = 'approve' },
    (candidate) => { candidate.executionPolicy.permissionPolicy.boardChat = true },
    (candidate) => { candidate.executionPolicy.permissionPolicy.hand = true }
  ]
  for (const mutate of mutations) {
    const candidate = input('claude')
    mutate(candidate)
    assert.throws(
      () => evaluateManagedAgentEnvironment(candidate),
      (error) => error?.code === 'MANAGED_AGENT_POLICY_INVALID'
    )
  }
})

test('detects lock/result drift before a run can be created', () => {
  for (const mutate of [
    (candidate) => { candidate.compatibilityResult.exactVersion = '2.1.221' },
    (candidate) => { candidate.compatibilityResult.distribution.publisher = 'Untrusted' },
    (candidate) => { candidate.compatibilityResult.version.stdout = '2.1.221 (Claude Code)\n' },
    (candidate) => { candidate.compatibilityResult.health.exitCode = 1 }
  ]) {
    const candidate = input('claude')
    mutate(candidate)
    let createRunCalls = 0
    assert.throws(
      () => {
        evaluateManagedAgentEnvironment(candidate)
        createRunCalls += 1
      },
      (error) => error?.code === 'MANAGED_AGENT_LOCK_MISMATCH'
    )
    assert.equal(createRunCalls, 0)
  }
})
