#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PHASES = Object.freeze(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'])
const PLATFORM_TARGETS = Object.freeze([
  'darwin-x64',
  'darwin-arm64',
  'win32-x64',
  'linux-x64',
  'linux-arm64'
])
const PLATFORM_FIELDS = Object.freeze(['artifact', 'packagedHost', 'signature', 'upgrade'])
const IMPLEMENTATION_STATUSES = new Set(['Pass', 'Skip', 'Unknown', 'Partial', 'Fail'])
const EVIDENCE_STATUSES = new Set(['Verified', 'Unsupported', 'Unknown', 'Partial', 'Fail'])
const MAX_COMPLETION_EVIDENCE_BYTES = 64 * 1024
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const SEMVER_PATTERN = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u
const LOCAL_MAC_VERIFICATION_FIELDS = Object.freeze([
  'build',
  'docs',
  'focused',
  'lintDelta',
  'paperclip',
  'root',
  'security'
])
export const DEFAULT_COMPLETION_EVIDENCE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../specs/010-paperclip-agent-workspace/evidence/p7-completion-status.json'
)
export const DEFAULT_LOCAL_MAC_COMPLETION_EVIDENCE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../specs/011-paperclip-local-mac-completion/evidence/completion.json'
)

export class CompletionStatusError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CompletionStatusError'
    this.code = code
  }
}

function fail(code, message) {
  throw new CompletionStatusError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('COMPLETION_INPUT_INVALID', `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('COMPLETION_INPUT_INVALID', `${label} is not closed`)
  }
}

function validateImplementationEvidence(value, label) {
  exactKeys(value, ['status'], label)
  if (!IMPLEMENTATION_STATUSES.has(value.status)) {
    fail('COMPLETION_INPUT_INVALID', `${label} status is invalid`)
  }
}

function validateInput(input) {
  exactKeys(
    input,
    ['acpx', 'managedCli', 'phases', 'platforms', 'review', 'schemaVersion', 'spec009'],
    'Completion input'
  )
  if (input.schemaVersion !== 1) {
    fail('COMPLETION_INPUT_INVALID', 'Completion input schema is invalid')
  }
  validateImplementationEvidence(input.spec009, '009 evidence')
  exactKeys(input.phases, PHASES, 'Phase evidence')
  for (const phase of PHASES) validateImplementationEvidence(input.phases[phase], phase)

  exactKeys(input.managedCli, ['claude', 'codex'], 'Managed CLI evidence')
  for (const cli of ['claude', 'codex']) {
    const evidence = input.managedCli[cli]
    exactKeys(evidence, ['acpxReachable', 'compatibility', 'integration'], `${cli} evidence`)
    if (
      typeof evidence.acpxReachable !== 'boolean' ||
      !EVIDENCE_STATUSES.has(evidence.compatibility) ||
      !IMPLEMENTATION_STATUSES.has(evidence.integration)
    ) {
      fail('COMPLETION_INPUT_INVALID', `${cli} evidence is invalid`)
    }
  }

  exactKeys(input.acpx, ['assertionCount', 'epipeCount', 'status'], 'ACPX evidence')
  if (
    !Number.isSafeInteger(input.acpx.assertionCount) ||
    input.acpx.assertionCount < 0 ||
    !Number.isSafeInteger(input.acpx.epipeCount) ||
    input.acpx.epipeCount < 0 ||
    !IMPLEMENTATION_STATUSES.has(input.acpx.status)
  ) {
    fail('COMPLETION_INPUT_INVALID', 'ACPX evidence is invalid')
  }

  exactKeys(input.review, ['liveReviewE2e', 'snapshotBackend', 'uiState'], 'Review evidence')
  if (
    !IMPLEMENTATION_STATUSES.has(input.review.liveReviewE2e) ||
    !['Supported', 'Unsupported', 'Unknown'].includes(input.review.snapshotBackend) ||
    !['verified_snapshot', 'live_unstable', 'unverified'].includes(input.review.uiState)
  ) {
    fail('COMPLETION_INPUT_INVALID', 'Review evidence is invalid')
  }

  exactKeys(input.platforms, PLATFORM_TARGETS, 'Platform evidence')
  for (const target of PLATFORM_TARGETS) {
    exactKeys(input.platforms[target], PLATFORM_FIELDS, `${target} evidence`)
    for (const field of PLATFORM_FIELDS) {
      if (!EVIDENCE_STATUSES.has(input.platforms[target][field])) {
        fail('COMPLETION_INPUT_INVALID', `${target} ${field} evidence is invalid`)
      }
    }
  }
}

function validateLocalMacInput(input) {
  exactKeys(
    input,
    [
      'acceptanceProfile',
      'artifact',
      'cli',
      'hand',
      'review',
      'schemaVersion',
      'status',
      'target',
      'upgrade',
      'verification'
    ],
    'Local mac completion input'
  )
  if (
    input.schemaVersion !== 2 ||
    input.target !== 'local-mac' ||
    input.acceptanceProfile !== 'build_only' ||
    !IMPLEMENTATION_STATUSES.has(input.status) ||
    typeof input.hand !== 'boolean'
  ) {
    fail('COMPLETION_INPUT_INVALID', 'Local mac completion identity is invalid')
  }

  exactKeys(
    input.artifact,
    [
      'arch',
      'artifactDigest',
      'artifactName',
      'build',
      'collected',
      'packagedHost',
      'platform',
      'releaseEligible',
      'skipped',
      'supportReason',
      'supportState'
    ],
    'Local mac artifact evidence'
  )
  if (
    !SHA256_PATTERN.test(input.artifact.artifactDigest) ||
    typeof input.artifact.artifactName !== 'string' ||
    input.artifact.artifactName.length === 0 ||
    path.basename(input.artifact.artifactName) !== input.artifact.artifactName ||
    !EVIDENCE_STATUSES.has(input.artifact.build) ||
    !EVIDENCE_STATUSES.has(input.artifact.packagedHost) ||
    typeof input.artifact.releaseEligible !== 'boolean' ||
    !Number.isSafeInteger(input.artifact.collected) ||
    input.artifact.collected < 0 ||
    !Number.isSafeInteger(input.artifact.skipped) ||
    input.artifact.skipped < 0
  ) {
    fail('COMPLETION_INPUT_INVALID', 'Local mac artifact evidence is invalid')
  }

  exactKeys(input.cli, ['claude', 'codex'], 'Local mac CLI evidence')
  for (const cliId of ['claude', 'codex']) {
    const cli = input.cli[cliId]
    exactKeys(
      cli,
      ['artifactDigest', 'compatibility', 'integration', 'reason', 'version'],
      `${cliId} local mac evidence`
    )
    if (
      !SHA256_PATTERN.test(cli.artifactDigest) ||
      !SEMVER_PATTERN.test(cli.version) ||
      !EVIDENCE_STATUSES.has(cli.compatibility) ||
      !IMPLEMENTATION_STATUSES.has(cli.integration) ||
      (cli.reason !== null && typeof cli.reason !== 'string')
    ) {
      fail('COMPLETION_INPUT_INVALID', `${cliId} local mac evidence is invalid`)
    }
  }

  exactKeys(input.review, ['snapshotBackend', 'uiState'], 'Local mac review evidence')
  if (
    !['Supported', 'Unsupported', 'Unknown'].includes(input.review.snapshotBackend) ||
    !['verified_snapshot', 'live_unstable', 'unverified'].includes(input.review.uiState)
  ) {
    fail('COMPLETION_INPUT_INVALID', 'Local mac review evidence is invalid')
  }
  exactKeys(input.upgrade, ['reason', 'state'], 'Local mac upgrade evidence')
  if (
    !EVIDENCE_STATUSES.has(input.upgrade.state) ||
    typeof input.upgrade.reason !== 'string'
  ) {
    fail('COMPLETION_INPUT_INVALID', 'Local mac upgrade evidence is invalid')
  }
  exactKeys(input.verification, LOCAL_MAC_VERIFICATION_FIELDS, 'Local mac verification evidence')
  for (const field of LOCAL_MAC_VERIFICATION_FIELDS) {
    if (!IMPLEMENTATION_STATUSES.has(input.verification[field])) {
      fail('COMPLETION_INPUT_INVALID', 'Local mac verification evidence is invalid')
    }
  }
}

function addGate(gates, scope, id, status) {
  gates.push({ id, scope, status })
}

function reviewSupportsMvp(review) {
  if (review.liveReviewE2e !== 'Pass') return false
  if (review.snapshotBackend === 'Supported') return review.uiState === 'verified_snapshot'
  if (review.snapshotBackend === 'Unsupported') {
    return ['live_unstable', 'unverified'].includes(review.uiState)
  }
  return false
}

export function reportCompletionStatus(input) {
  validateInput(input)
  const gates = []
  let mvpImplementation = true
  if (input.spec009.status !== 'Pass') {
    mvpImplementation = false
    addGate(gates, 'mvp', '009', input.spec009.status)
  }
  for (const phase of PHASES) {
    if (input.phases[phase].status !== 'Pass') {
      mvpImplementation = false
      addGate(gates, 'mvp', phase, input.phases[phase].status)
    }
  }

  for (const [cli, evidence] of Object.entries(input.managedCli)) {
    if (evidence.compatibility !== 'Verified') {
      mvpImplementation = false
      addGate(gates, 'mvp', `${cli}Compatibility`, evidence.compatibility)
    }
    if (evidence.integration !== 'Pass') {
      mvpImplementation = false
      addGate(gates, 'mvp', `${cli}Integration`, evidence.integration)
    }
  }
  const acpxReachablePaths = Object.values(input.managedCli).filter(
    (evidence) => evidence.acpxReachable
  )
  if (input.acpx.status !== 'Pass') {
    if (acpxReachablePaths.length > 0) {
      mvpImplementation = false
      addGate(gates, 'mvp', 'acpx', input.acpx.status)
    } else {
      addGate(gates, 'capability', 'acpx', input.acpx.status)
    }
  }

  if (!reviewSupportsMvp(input.review)) {
    mvpImplementation = false
    addGate(gates, 'mvp', 'liveReview', input.review.liveReviewE2e)
  }
  const stableReviewSupported =
    input.review.snapshotBackend === 'Supported' && input.review.uiState === 'verified_snapshot'
  if (!stableReviewSupported) {
    addGate(gates, 'capability', 'stableReview', input.review.snapshotBackend)
  }

  const platforms = {}
  for (const target of PLATFORM_TARGETS) {
    const platformGates = []
    for (const field of PLATFORM_FIELDS) {
      const status = input.platforms[target][field]
      if (status !== 'Verified') {
        platformGates.push(field)
        addGate(gates, `platform:${target}`, field, status)
      }
    }
    if (!stableReviewSupported) {
      platformGates.push('stableReview')
      addGate(gates, `platform:${target}`, 'stableReview', input.review.snapshotBackend)
    }
    if (!mvpImplementation) platformGates.push('mvpImplementation')
    platforms[target] = Object.freeze({
      openGates: Object.freeze(platformGates),
      supported: mvpImplementation && platformGates.length === 0
    })
  }
  gates.sort((left, right) => {
    const scopeOrder = compareCodePoints(left.scope, right.scope)
    return scopeOrder === 0 ? compareCodePoints(left.id, right.id) : scopeOrder
  })
  return Object.freeze({
    capabilities: Object.freeze({
      acpx: Object.freeze({
        assertionCount: input.acpx.assertionCount,
        epipeCount: input.acpx.epipeCount,
        state: input.acpx.status
      }),
      hand: Object.freeze({ reason: 'out_of_scope', state: 'Unsupported' }),
      stableReview: Object.freeze({
        reason: stableReviewSupported ? null : 'snapshot_backend_unavailable',
        state: stableReviewSupported ? 'Supported' : input.review.snapshotBackend
      })
    }),
    fivePlatformReleaseReady: PLATFORM_TARGETS.every((target) => platforms[target].supported),
    mvpImplementation,
    openGates: Object.freeze(gates),
    platforms: Object.freeze(platforms),
    schemaVersion: 1
  })
}

function localMacGate(gates, id, status) {
  gates.push({ id, scope: 'local-mac', status })
}

export function reportLocalMacCompletionStatus(input) {
  validateLocalMacInput(input)
  const gates = []
  for (const [cliId, cli] of Object.entries(input.cli)) {
    if (cli.compatibility !== 'Verified') {
      localMacGate(gates, `${cliId}Compatibility`, cli.compatibility)
    }
  }
  if (input.cli.codex.integration !== 'Pass') {
    localMacGate(gates, 'codexIntegration', input.cli.codex.integration)
  }
  const claudeProviderPartial =
    input.cli.claude.integration === 'Partial' &&
    input.cli.claude.reason === 'external_provider_rate_limited'
  if (input.cli.claude.integration !== 'Pass' && !claudeProviderPartial) {
    localMacGate(gates, 'claudeIntegration', input.cli.claude.integration)
  }
  for (const field of LOCAL_MAC_VERIFICATION_FIELDS) {
    if (input.verification[field] !== 'Pass') {
      localMacGate(gates, field, input.verification[field])
    }
  }
  if (
    input.artifact.platform !== 'darwin' ||
    input.artifact.arch !== 'arm64' ||
    input.artifact.supportState !== 'LocalOnly' ||
    input.artifact.supportReason !== 'adhoc_local_distribution' ||
    input.artifact.releaseEligible !== false ||
    input.artifact.build !== 'Verified' ||
    input.artifact.packagedHost !== 'Unsupported' ||
    input.artifact.collected !== 0 ||
    input.artifact.skipped !== 5
  ) {
    localMacGate(gates, 'artifactBuild', input.artifact.build)
  }
  const stableReviewSupported =
    input.review.snapshotBackend === 'Supported' && input.review.uiState === 'verified_snapshot'
  const honestLiveFallback =
    input.review.snapshotBackend === 'Unsupported' && input.review.uiState === 'live_unstable'
  if (!stableReviewSupported && !honestLiveFallback) {
    localMacGate(gates, 'review', input.review.snapshotBackend)
  }
  if (
    input.upgrade.state !== 'Unsupported' ||
    input.upgrade.reason !== 'unsupported:first_paperclip_release_no_prior_artifact'
  ) {
    localMacGate(gates, 'upgrade', input.upgrade.state)
  }
  if (input.hand !== false) localMacGate(gates, 'hand', String(input.hand))
  if (input.status !== 'Pass') localMacGate(gates, 'declaredStatus', input.status)
  gates.sort((left, right) => compareCodePoints(left.id, right.id))
  return Object.freeze({
    acceptanceProfile: input.acceptanceProfile,
    capabilities: Object.freeze({
      hand: Object.freeze({ reason: 'out_of_scope', state: 'Unsupported' }),
      stableReview: Object.freeze({
        reason: stableReviewSupported ? null : 'snapshot_backend_unavailable',
        state: stableReviewSupported ? 'Supported' : input.review.snapshotBackend
      })
    }),
    distribution: Object.freeze({ releaseEligible: false, state: 'LocalOnly' }),
    localMacCompletion: gates.length === 0,
    managedCli: Object.freeze({
      claude: Object.freeze(structuredClone(input.cli.claude)),
      codex: Object.freeze(structuredClone(input.cli.codex))
    }),
    openGates: Object.freeze(gates),
    packagedHostE2e: Object.freeze({
      reason: 'out_of_scope_by_user_build_only_acceptance',
      state: 'Unsupported'
    }),
    schemaVersion: 2,
    target: 'local-mac'
  })
}

function currentPlatformTarget() {
  const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : null
  const target = arch === null ? null : `${process.platform}-${arch}`
  if (target === null || !PLATFORM_TARGETS.includes(target)) {
    fail('COMPLETION_TARGET_OPEN', 'Current platform is outside the release matrix')
  }
  return target
}

export function requireCompletionTarget(report, options) {
  exactKeys(options, ['mode', 'target'], 'Completion target options')
  if (
    !['report', 'require'].includes(options.mode) ||
    !['mvp', 'platform', 'five-platform', 'local-mac'].includes(options.target)
  ) {
    fail('COMPLETION_ARGUMENT_INVALID', 'Completion target options are invalid')
  }
  if (options.mode === 'report') return report
  const passed =
    options.target === 'local-mac'
      ? report.localMacCompletion === true
      : options.target === 'mvp'
      ? report.mvpImplementation === true
      : options.target === 'platform'
        ? report.platforms?.[currentPlatformTarget()]?.supported === true
        : report.fivePlatformReleaseReady === true
  if (!passed) fail('COMPLETION_TARGET_OPEN', 'Requested completion target remains open')
  return report
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 2) {
    fail('COMPLETION_ARGUMENT_INVALID', 'Exact target and mode arguments are required')
  }
  const parsed = {}
  for (const argument of argv) {
    if (typeof argument !== 'string' || !argument.includes('=')) {
      fail('COMPLETION_ARGUMENT_INVALID', 'Completion argument is invalid')
    }
    const [flag, value, ...extra] = argument.split('=')
    const key = flag === '--target' ? 'target' : flag === '--mode' ? 'mode' : null
    if (key === null || value.length === 0 || extra.length > 0 || Object.hasOwn(parsed, key)) {
      fail('COMPLETION_ARGUMENT_INVALID', 'Completion argument is unknown or duplicated')
    }
    parsed[key] = value
  }
  exactKeys(parsed, ['mode', 'target'], 'Completion arguments')
  if (
    !['report', 'require'].includes(parsed.mode) ||
    !['mvp', 'platform', 'five-platform', 'local-mac'].includes(parsed.target)
  ) {
    fail('COMPLETION_ARGUMENT_INVALID', 'Completion target or mode is invalid')
  }
  return parsed
}

export function loadCompletionEvidence({ evidencePath } = {}) {
  if (typeof evidencePath !== 'string' || evidencePath.length === 0) {
    fail('COMPLETION_EVIDENCE_UNAVAILABLE', 'Explicit completion evidence path is required')
  }
  let stats
  try {
    stats = fs.lstatSync(evidencePath)
  } catch {
    fail('COMPLETION_EVIDENCE_UNAVAILABLE', 'Explicit completion evidence is unavailable')
  }
  if (!stats.isFile() || stats.size === 0 || stats.size > MAX_COMPLETION_EVIDENCE_BYTES) {
    fail('COMPLETION_EVIDENCE_UNAVAILABLE', 'Explicit completion evidence is unavailable')
  }
  let evidence
  try {
    evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'))
  } catch {
    fail('COMPLETION_EVIDENCE_INVALID', 'Explicit completion evidence is not valid JSON')
  }
  if (evidence?.target === 'local-mac') validateLocalMacInput(evidence)
  else validateInput(evidence)
  return evidence
}

export function runStatusCommand({ argv, evidencePath, write } = {}) {
  if (typeof write !== 'function') {
    fail('COMPLETION_ARGUMENT_INVALID', 'Status output writer is required')
  }
  const options = parseArguments(argv)
  const resolvedEvidencePath =
    evidencePath ??
    (options.target === 'local-mac'
      ? DEFAULT_LOCAL_MAC_COMPLETION_EVIDENCE_PATH
      : DEFAULT_COMPLETION_EVIDENCE_PATH)
  const evidence = loadCompletionEvidence({ evidencePath: resolvedEvidencePath })
  const report =
    options.target === 'local-mac'
      ? reportLocalMacCompletionStatus(evidence)
      : reportCompletionStatus(evidence)
  requireCompletionTarget(report, options)
  write(`${JSON.stringify(report)}\n`)
  return report
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    runStatusCommand({
      argv: process.argv.slice(2),
      write: (value) => process.stdout.write(value)
    })
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'COMPLETION_STATUS_FAILED', status: 'Fail' })}\n`
    )
    process.exitCode = 1
  }
}
