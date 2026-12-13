import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import os from 'node:os'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/report-status.mjs')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-14B must provide scripts/paperclip/report-status.mjs'
)

const {
  loadCompletionEvidence,
  parseArguments,
  reportCompletionStatus,
  requireCompletionTarget,
  runStatusCommand
} = await import(pathToFileURL(implementationPath).href)

const platformTargets = ['darwin-x64', 'darwin-arm64', 'win32-x64', 'linux-x64', 'linux-arm64']

function evidence(status = 'Pass') {
  return { status }
}

function fixture() {
  return {
    acpx: {
      assertionCount: 109,
      epipeCount: 0,
      status: 'Pass'
    },
    managedCli: {
      claude: { acpxReachable: false, compatibility: 'Verified', integration: 'Pass' },
      codex: { acpxReachable: false, compatibility: 'Verified', integration: 'Pass' }
    },
    phases: Object.fromEntries(
      ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'].map((phase) => [phase, evidence()])
    ),
    platforms: Object.fromEntries(
      platformTargets.map((target) => [
        target,
        {
          artifact: 'Verified',
          packagedHost: 'Verified',
          signature: 'Verified',
          upgrade: 'Verified'
        }
      ])
    ),
    review: {
      liveReviewE2e: 'Pass',
      snapshotBackend: 'Supported',
      uiState: 'verified_snapshot'
    },
    schemaVersion: 1,
    spec009: evidence()
  }
}

function localMacFixture() {
  return {
    acceptanceProfile: 'build_only',
    artifact: {
      arch: 'arm64',
      artifactDigest: 'c'.repeat(64),
      artifactName: 'GitHave-Paperclip-2.0.0-darwin-arm64.dmg',
      build: 'Verified',
      collected: 0,
      packagedHost: 'Unsupported',
      platform: 'darwin',
      releaseEligible: false,
      skipped: 5,
      supportReason: 'adhoc_local_distribution',
      supportState: 'LocalOnly'
    },
    cli: {
      claude: {
        artifactDigest: 'a'.repeat(64),
        compatibility: 'Verified',
        integration: 'Partial',
        reason: 'external_provider_rate_limited',
        version: '2.1.226'
      },
      codex: {
        artifactDigest: 'b'.repeat(64),
        compatibility: 'Verified',
        integration: 'Pass',
        reason: null,
        version: '0.145.0'
      }
    },
    hand: false,
    review: {
      snapshotBackend: 'Unsupported',
      uiState: 'live_unstable'
    },
    schemaVersion: 2,
    status: 'Pass',
    target: 'local-mac',
    upgrade: {
      reason: 'unsupported:first_paperclip_release_no_prior_artifact',
      state: 'Unsupported'
    },
    verification: {
      build: 'Pass',
      docs: 'Pass',
      focused: 'Pass',
      lintDelta: 'Pass',
      paperclip: 'Pass',
      root: 'Pass',
      security: 'Pass'
    }
  }
}

test('reports separate MVP, per-platform, five-platform, and capability truth', () => {
  const report = reportCompletionStatus(fixture())
  assert.equal(report.mvpImplementation, true)
  assert.equal(report.fivePlatformReleaseReady, true)
  assert.equal(
    Object.values(report.platforms).every((platform) => platform.supported),
    true
  )
  assert.deepEqual(report.openGates, [])
  assert.deepEqual(report.capabilities.hand, {
    state: 'Unsupported',
    reason: 'out_of_scope'
  })
  assert.doesNotMatch(JSON.stringify(report), /"Ready"/u)
})

test('fails MVP for skipped, unknown, partial, or failed required implementation evidence', () => {
  for (const status of ['Skip', 'Unknown', 'Partial', 'Fail']) {
    const input = fixture()
    input.phases.P4.status = status
    const report = reportCompletionStatus(input)
    assert.equal(report.mvpImplementation, false)
    assert.equal(
      report.openGates.some((gate) => gate.scope === 'mvp'),
      true
    )
  }
  const spec = fixture()
  spec.spec009.status = 'Unknown'
  assert.equal(reportCompletionStatus(spec).mvpImplementation, false)
})

test('always requires managed CLI compatibility and integration independently of ACPX reachability', () => {
  for (const cli of ['claude', 'codex']) {
    const incompatible = fixture()
    incompatible.managedCli[cli].compatibility = 'Unknown'
    assert.equal(reportCompletionStatus(incompatible).mvpImplementation, false)
    assert.equal(
      reportCompletionStatus(incompatible).openGates.some(
        (gate) => gate.id === `${cli}Compatibility` && gate.scope === 'mvp'
      ),
      true
    )

    const unverifiedRun = fixture()
    unverifiedRun.managedCli[cli].integration = 'Fail'
    assert.equal(reportCompletionStatus(unverifiedRun).mvpImplementation, false)
    assert.equal(
      reportCompletionStatus(unverifiedRun).openGates.some(
        (gate) => gate.id === `${cli}Integration` && gate.scope === 'mvp'
      ),
      true
    )
  }
})

test('treats ACPX Partial as MVP-required only when an actual trace makes ACPX reachable', () => {
  const reachable = fixture()
  reachable.acpx = { assertionCount: 109, epipeCount: 13, status: 'Partial' }
  reachable.managedCli.claude.acpxReachable = true
  const reachableReport = reportCompletionStatus(reachable)
  assert.equal(reachableReport.mvpImplementation, false)
  assert.equal(reachableReport.capabilities.acpx.state, 'Partial')
  assert.equal(
    reachableReport.openGates.some((gate) => gate.id === 'acpx' && gate.scope === 'mvp'),
    true
  )

  const unreachable = fixture()
  unreachable.acpx = { assertionCount: 109, epipeCount: 13, status: 'Partial' }
  const unreachableReport = reportCompletionStatus(unreachable)
  assert.equal(unreachableReport.mvpImplementation, true)
  assert.equal(unreachableReport.capabilities.acpx.state, 'Partial')
  assert.equal(
    unreachableReport.openGates.some((gate) => gate.id === 'acpx' && gate.scope === 'capability'),
    true
  )
})

test('keeps SnapshotBackend Unsupported out of MVP only with honest live review fallback', () => {
  const fallback = fixture()
  fallback.review = {
    liveReviewE2e: 'Pass',
    snapshotBackend: 'Unsupported',
    uiState: 'live_unstable'
  }
  const fallbackReport = reportCompletionStatus(fallback)
  assert.equal(fallbackReport.mvpImplementation, true)
  assert.equal(fallbackReport.fivePlatformReleaseReady, false)
  assert.equal(
    Object.values(fallbackReport.platforms).every((platform) => !platform.supported),
    true
  )
  assert.equal(fallbackReport.capabilities.stableReview.state, 'Unsupported')

  for (const mutation of [
    { liveReviewE2e: 'Unknown', uiState: 'live_unstable' },
    { liveReviewE2e: 'Fail', uiState: 'unverified' },
    { liveReviewE2e: 'Pass', uiState: 'verified_snapshot' }
  ]) {
    const invalid = fixture()
    invalid.review = { snapshotBackend: 'Unsupported', ...mutation }
    assert.equal(reportCompletionStatus(invalid).mvpImplementation, false)
  }
})

test('keeps platform-only old-pair, signature, artifact, and packaged evidence scoped', () => {
  for (const field of ['artifact', 'signature', 'upgrade', 'packagedHost']) {
    const input = fixture()
    input.platforms['linux-arm64'][field] = field === 'upgrade' ? 'Unsupported' : 'Unknown'
    const report = reportCompletionStatus(input)
    assert.equal(report.mvpImplementation, true)
    assert.equal(report.platforms['linux-arm64'].supported, false)
    assert.equal(report.fivePlatformReleaseReady, false)
    assert.equal(
      report.openGates.some((gate) => gate.scope === 'platform:linux-arm64' && gate.id === field),
      true
    )
  }
})

test('enforces report versus require for mvp, current platform, and five-platform targets', () => {
  const input = fixture()
  input.platforms['darwin-arm64'].signature = 'Unknown'
  const report = reportCompletionStatus(input)
  assert.equal(requireCompletionTarget(report, { mode: 'report', target: 'platform' }), report)
  assert.equal(requireCompletionTarget(report, { mode: 'require', target: 'mvp' }), report)
  assert.throws(
    () => requireCompletionTarget(report, { mode: 'require', target: 'platform' }),
    (error) => error?.code === 'COMPLETION_TARGET_OPEN'
  )
  assert.throws(
    () => requireCompletionTarget(report, { mode: 'require', target: 'five-platform' }),
    (error) => error?.code === 'COMPLETION_TARGET_OPEN'
  )
})

test('accepts only the exact target and mode CLI', () => {
  assert.deepEqual(parseArguments(['--target=mvp', '--mode=report']), {
    mode: 'report',
    target: 'mvp'
  })
  assert.deepEqual(parseArguments(['--mode=require', '--target=five-platform']), {
    mode: 'require',
    target: 'five-platform'
  })
  assert.deepEqual(parseArguments(['--target=local-mac', '--mode=require']), {
    mode: 'require',
    target: 'local-mac'
  })
  for (const argv of [
    [],
    ['--target=mvp'],
    ['--target=all', '--mode=report'],
    ['--target=mvp', '--mode=check'],
    ['--target=mvp', '--mode=report', '--platform=darwin-arm64']
  ]) {
    assert.throws(() => parseArguments(argv))
  }
})

test('requires one explicit closed 011 evidence file for the local-mac completion target', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paperclip-local-mac-status-'))
  try {
    const evidencePath = path.join(temporaryRoot, 'completion.json')
    fs.writeFileSync(evidencePath, `${JSON.stringify(localMacFixture())}\n`, { mode: 0o600 })
    const output = []
    const report = runStatusCommand({
      argv: ['--target=local-mac', '--mode=require'],
      evidencePath,
      write: (value) => output.push(value)
    })
    assert.equal(report.localMacCompletion, true)
    assert.equal(report.acceptanceProfile, 'build_only')
    assert.deepEqual(report.distribution, {
      releaseEligible: false,
      state: 'LocalOnly'
    })
    assert.deepEqual(report.packagedHostE2e, {
      reason: 'out_of_scope_by_user_build_only_acceptance',
      state: 'Unsupported'
    })
    assert.deepEqual(report.capabilities.hand, {
      reason: 'out_of_scope',
      state: 'Unsupported'
    })
    assert.equal(report.managedCli.claude.integration, 'Partial')
    assert.equal(report.openGates.length, 0)
    assert.deepEqual(JSON.parse(output.join('')), report)

    for (const mutate of [
      (value) => (value.artifact.build = 'Fail'),
      (value) => (value.artifact.releaseEligible = true),
      (value) => (value.cli.codex.integration = 'Partial'),
      (value) => (value.hand = true)
    ]) {
      const invalid = localMacFixture()
      mutate(invalid)
      fs.writeFileSync(evidencePath, `${JSON.stringify(invalid)}\n`, { mode: 0o600 })
      assert.throws(
        () =>
          runStatusCommand({
            argv: ['--target=local-mac', '--mode=require'],
            evidencePath,
            write: () => {}
          }),
        (error) => error?.code === 'COMPLETION_TARGET_OPEN'
      )
    }
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})

test('loads one explicit closed machine-evidence file for the production status command', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paperclip-completion-status-'))
  try {
    const evidencePath = path.join(temporaryRoot, 'completion.json')
    fs.writeFileSync(evidencePath, `${JSON.stringify(fixture())}\n`, { mode: 0o600 })

    assert.deepEqual(loadCompletionEvidence({ evidencePath }), fixture())
    const output = []
    const report = runStatusCommand({
      argv: ['--target=mvp', '--mode=require'],
      evidencePath,
      write: (value) => output.push(value)
    })
    assert.equal(report.mvpImplementation, true)
    assert.deepEqual(JSON.parse(output.join('')), report)

    fs.rmSync(evidencePath)
    assert.throws(
      () => loadCompletionEvidence({ evidencePath }),
      (error) => error?.code === 'COMPLETION_EVIDENCE_UNAVAILABLE'
    )
    fs.symlinkSync(path.join(temporaryRoot, 'missing.json'), evidencePath)
    assert.throws(
      () => loadCompletionEvidence({ evidencePath }),
      (error) => error?.code === 'COMPLETION_EVIDENCE_UNAVAILABLE'
    )
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})

test('rejects malformed or non-closed completion evidence before status aggregation', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paperclip-completion-status-'))
  try {
    const evidencePath = path.join(temporaryRoot, 'completion.json')
    fs.writeFileSync(evidencePath, '{not-json}\n', { mode: 0o600 })
    assert.throws(
      () => loadCompletionEvidence({ evidencePath }),
      (error) => error?.code === 'COMPLETION_EVIDENCE_INVALID'
    )

    fs.writeFileSync(evidencePath, `${JSON.stringify({ ...fixture(), unexpected: true })}\n`, {
      mode: 0o600
    })
    assert.throws(
      () => loadCompletionEvidence({ evidencePath }),
      (error) => error?.code === 'COMPLETION_INPUT_INVALID'
    )
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true })
  }
})
