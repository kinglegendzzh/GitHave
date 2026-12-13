import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/agentCliCompatibilityLock.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P5-01A RED: agentCliCompatibilityLock.js must implement the adjacent GREEN'
)

const { probeAgentCliCompatibility, validateAgentCliCompatibilityLock } = await import(
  pathToFileURL(implementationPath).href
)

const digest = (character) => character.repeat(64)

function cliEntry(cliId, exactVersion, outputRegex, character) {
  return {
    cliId,
    exactVersion,
    distribution: {
      packageName: cliId === 'claude' ? '@anthropic-ai/claude-code' : '@openai/codex',
      publisher: cliId === 'claude' ? 'Anthropic' : 'OpenAI',
      registry: 'https://registry.npmjs.org',
      provenance: `npm:${cliId}@${exactVersion}`,
      artifactDigest: digest(character)
    },
    supportedPlatforms: ['darwin-arm64', 'linux-x64', 'win32-x64'],
    probes: {
      version: {
        argv: ['--version'],
        outputRegex,
        outputStream: 'stdout',
        timeoutMs: 5_000,
        maxOutputBytes: 8_192
      },
      health: {
        argv: ['doctor', '--json'],
        outputRegex: '^\\{"status":"ok"\\}\\n?$',
        outputStream: 'stdout',
        timeoutMs: 10_000,
        maxOutputBytes: 65_536
      }
    },
    capabilities: [
      { capabilityId: 'managed_run', evidenceDigest: digest(character) },
      { capabilityId: 'session_continuity', evidenceDigest: digest(character) },
      { capabilityId: 'cancel', evidenceDigest: digest(character) },
      { capabilityId: 'tool_events', evidenceDigest: digest(character) },
      { capabilityId: 'cost', evidenceDigest: digest(character) },
      { capabilityId: 'skills', evidenceDigest: digest(character) },
      { capabilityId: 'verification', evidenceDigest: digest(character) }
    ],
    adapterVersion: `paperclip-${cliId}-adapter-v1`,
    sessionCodecVersion: `${cliId}-session-v1`,
    testedAt: '2026-08-10T00:00:00.000Z',
    evidenceDigest: digest(character)
  }
}

function validLock() {
  return {
    schemaVersion: 1,
    lockRevision: '2026-08-10',
    clis: {
      claude: cliEntry('claude', '2.1.220', '^2\\.1\\.220 \\(Claude Code\\)\\n?$', 'a'),
      codex: cliEntry('codex', '0.122.0', '^codex-cli 0\\.122\\.0\\n?$', 'b')
    }
  }
}

function matchingIdentity(entry, executablePath = `/opt/vendor/bin/${entry.cliId}`) {
  return {
    executablePath,
    distribution: structuredClone(entry.distribution)
  }
}

function driverFor(entry, overrides = {}) {
  const calls = []
  const driver = {
    async locate(input) {
      calls.push({ kind: 'locate', input: structuredClone(input) })
      return overrides.locate === undefined
        ? matchingIdentity(entry)
        : structuredClone(overrides.locate)
    },
    async run(input) {
      calls.push({ kind: 'run', input: structuredClone(input) })
      if (overrides.run) return structuredClone(await overrides.run(input))
      if (input.argv[0] === '--version') {
        return {
          exitCode: 0,
          signal: null,
          stdout: entry.cliId === 'claude' ? '2.1.220 (Claude Code)\n' : 'codex-cli 0.122.0\n',
          stderr: ''
        }
      }
      return { exitCode: 0, signal: null, stdout: '{"status":"ok"}\n', stderr: '' }
    }
  }
  return { calls, driver }
}

test('accepts only a closed, immutable exact compatibility lock', () => {
  const validated = validateAgentCliCompatibilityLock(validLock())
  assert.equal(Object.isFrozen(validated), true)
  assert.equal(Object.isFrozen(validated.clis.claude.probes.version.argv), true)
  assert.equal(validated.clis.claude.exactVersion, '2.1.220')
  assert.equal(validated.clis.codex.distribution.packageName, '@openai/codex')

  const mutations = [
    (lock) => {
      lock.extra = true
    },
    (lock) => {
      lock.clis.claude.extra = true
    },
    (lock) => {
      lock.clis.claude.exactVersion = '^2.1.220'
    },
    (lock) => {
      lock.clis.claude.exactVersion = 'latest'
    },
    (lock) => {
      lock.clis.claude.distribution.provenance = 'npm:claude@latest'
    },
    (lock) => {
      lock.clis.claude.distribution.artifactDigest = ''
    },
    (lock) => {
      lock.clis.claude.probes.version.outputRegex = '2.1.220'
    },
    (lock) => {
      lock.clis.claude.probes.version.argv = '--version'
    },
    (lock) => {
      lock.clis.claude.capabilities[0].evidenceDigest = null
    },
    (lock) => {
      lock.clis.claude.capabilities[0].capabilityId = 'approve_all'
    },
    (lock) => {
      lock.clis.claude.testedAt = 'sometime'
    }
  ]
  for (const mutate of mutations) {
    const candidate = validLock()
    mutate(candidate)
    assert.throws(
      () => validateAgentCliCompatibilityLock(candidate),
      (error) => error?.code === 'CLI_COMPATIBILITY_LOCK_INVALID'
    )
  }
})

test('runs fixed argv-only version and health probes after exact distribution identity', async () => {
  const lock = validLock()
  const entry = lock.clis.claude
  const fixture = driverFor(entry)
  const result = await probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: fixture.driver
  })
  assert.equal(result.status, 'verified')
  assert.equal(result.capabilityStatus, 'verified')
  assert.equal(result.reason, null)
  assert.equal(result.version.stdout, '2.1.220 (Claude Code)\n')
  assert.equal(result.health.stdout, '{"status":"ok"}\n')
  assert.equal(Object.isFrozen(result), true)
  assert.deepEqual(
    fixture.calls.map((call) => call.kind),
    ['locate', 'run', 'run']
  )
  assert.deepEqual(fixture.calls[0].input, {
    cliId: 'claude',
    expectedDistribution: entry.distribution
  })
  assert.deepEqual(
    fixture.calls.slice(1).map((call) => call.input),
    [
      {
        executablePath: '/opt/vendor/bin/claude',
        argv: ['--version'],
        env: {},
        shell: false,
        timeoutMs: 5_000,
        maxOutputBytes: 8_192
      },
      {
        executablePath: '/opt/vendor/bin/claude',
        argv: ['doctor', '--json'],
        env: {},
        shell: false,
        timeoutMs: 10_000,
        maxOutputBytes: 65_536
      }
    ]
  )
})

test('reports missing, mismatch and unsupported as machine-readable non-verified states', async () => {
  const lock = validLock()
  const entry = lock.clis.claude

  const missing = driverFor(entry, { locate: null })
  assert.deepEqual(
    await probeAgentCliCompatibility(lock, {
      cliId: 'claude',
      platform: 'darwin-arm64',
      driver: missing.driver
    }),
    {
      schemaVersion: 1,
      cliId: 'claude',
      exactVersion: '2.1.220',
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'executable_missing',
      executablePath: null,
      distribution: null,
      version: null,
      health: null
    }
  )

  const mismatchedIdentity = matchingIdentity(entry)
  mismatchedIdentity.distribution.publisher = 'Untrusted'
  const mismatch = driverFor(entry, { locate: mismatchedIdentity })
  const mismatchResult = await probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: mismatch.driver
  })
  assert.equal(mismatchResult.status, 'external_prerequisite')
  assert.equal(mismatchResult.reason, 'distribution_identity_mismatch')
  assert.equal(mismatch.calls.filter((call) => call.kind === 'run').length, 0)

  const unsupported = driverFor(entry)
  const unsupportedResult = await probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'linux-arm64',
    driver: unsupported.driver
  })
  assert.equal(unsupportedResult.status, 'unsupported')
  assert.equal(unsupportedResult.capabilityStatus, 'unsupported')
  assert.equal(unsupportedResult.reason, 'platform_unsupported')
  assert.deepEqual(unsupported.calls, [])
})

test('never treats package metadata as actual version or health evidence', async () => {
  const lock = validLock()
  const entry = lock.clis.codex
  const fixture = driverFor(entry, {
    run(input) {
      if (input.argv[0] === '--version') {
        return { exitCode: 137, signal: null, stdout: '', stderr: '' }
      }
      throw new Error('health must not run after a failed version probe')
    }
  })
  const result = await probeAgentCliCompatibility(lock, {
    cliId: 'codex',
    platform: 'darwin-arm64',
    driver: fixture.driver
  })
  assert.equal(result.status, 'external_prerequisite')
  assert.equal(result.capabilityStatus, 'unknown')
  assert.equal(result.reason, 'version_probe_failed')
  assert.equal(result.distribution.packageName, '@openai/codex')
  assert.equal(result.version.exitCode, 137)
  assert.equal(result.health, null)
  assert.deepEqual(
    fixture.calls.map((call) => call.kind),
    ['locate', 'run']
  )
})

test('fails closed on output drift, health failure and unknown CLI input', async () => {
  const lock = validLock()
  const entry = lock.clis.claude
  const versionDrift = driverFor(entry, {
    run(input) {
      if (input.argv[0] === '--version') {
        return { exitCode: 0, signal: null, stdout: '2.1.221 (Claude Code)\n', stderr: '' }
      }
      throw new Error('health must not run after version drift')
    }
  })
  const driftResult = await probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: versionDrift.driver
  })
  assert.equal(driftResult.status, 'external_prerequisite')
  assert.equal(driftResult.reason, 'version_output_mismatch')

  const healthDrift = driverFor(entry, {
    run(input) {
      if (input.argv[0] === '--version') {
        return {
          exitCode: 0,
          signal: null,
          stdout: '2.1.220 (Claude Code)\n',
          stderr: ''
        }
      }
      return { exitCode: 1, signal: null, stdout: '', stderr: 'not authenticated' }
    }
  })
  const healthResult = await probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: healthDrift.driver
  })
  assert.equal(healthResult.status, 'external_prerequisite')
  assert.equal(healthResult.reason, 'health_probe_failed')

  await assert.rejects(
    probeAgentCliCompatibility(lock, {
      cliId: 'other',
      platform: 'darwin-arm64',
      driver: healthDrift.driver
    }),
    (error) => error?.code === 'CLI_COMPATIBILITY_INPUT_INVALID'
  )
})

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function createCaskFixture(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-claude-cask-'))
  const caskroomName = options.caskroomName ?? 'Caskroom'
  const caskRoot = path.join(root, caskroomName, 'claude-code')
  const executablePath = path.join(caskRoot, '2.1.220', 'claude')
  const callsPath = path.join(root, 'probe-calls.txt')
  fs.mkdirSync(path.dirname(executablePath), { recursive: true })
  const executableBytes = Buffer.from(
    `#!/bin/sh\nprintf '%s\\n' "$1" >> '${callsPath}'\n` +
      `if [ "$1" = "--version" ]; then printf '2.1.220 (Claude Code)\\n'; exit 0; fi\n` +
      `if [ "$1" = "doctor" ] && [ "$2" = "--json" ]; then printf '{"status":"ok"}\\n'; exit 0; fi\n` +
      `exit 64\n`
  )
  fs.writeFileSync(executablePath, executableBytes, { mode: 0o755 })
  const artifactDigest = sha256(executableBytes)

  const lock = validLock()
  lock.lockRevision = '2026-08-16'
  lock.clis.claude.distribution = {
    packageName: 'homebrew-cask/claude-code',
    publisher: 'Anthropic',
    registry: 'https://downloads.claude.ai',
    provenance: 'homebrew-cask:claude-code@2.1.220',
    artifactDigest
  }
  lock.clis.claude.supportedPlatforms = ['darwin-arm64']

  const metadata = {
    full_token: 'claude-code',
    tap: 'homebrew/cask',
    version: '2.1.220',
    url: 'https://downloads.claude.ai/claude-code-releases/2.1.220/darwin-arm64/claude',
    url_specs: {
      verified: 'downloads.claude.ai/claude-code-releases/'
    },
    sha256: artifactDigest,
    artifacts: [
      {
        binary: ['claude'],
        target: '$HOMEBREW_PREFIX/bin/claude'
      }
    ]
  }
  options.mutateMetadata?.(metadata)
  const metadataPath = path.join(
    caskRoot,
    '.metadata',
    '2.1.220',
    '20260816000000.000',
    'Casks',
    'claude-code.json'
  )
  fs.mkdirSync(path.dirname(metadataPath), { recursive: true })
  if (options.metadataSymlink) {
    const target = path.join(root, 'external-claude-code.json')
    fs.writeFileSync(target, JSON.stringify(metadata))
    fs.symlinkSync(target, metadataPath)
  } else {
    fs.writeFileSync(metadataPath, JSON.stringify(metadata))
  }
  if (options.duplicateMetadata) {
    const duplicatePath = path.join(
      caskRoot,
      '.metadata',
      '2.1.220',
      '20260816000001.000',
      'Casks',
      'claude-code.json'
    )
    fs.mkdirSync(path.dirname(duplicatePath), { recursive: true })
    fs.writeFileSync(duplicatePath, JSON.stringify(metadata))
  }
  if (options.binaryDrift) fs.appendFileSync(executablePath, '# drift\n')

  const configDir = path.join(root, 'config')
  fs.mkdirSync(configDir)
  fs.writeFileSync(path.join(configDir, 'paperclip-agent-cli.lock.json'), JSON.stringify(lock))
  return { callsPath, executablePath, root }
}

function runProductionCompatibilityCli(fixture) {
  const result = spawnSync(process.execPath, [implementationPath, '--report', '--require=claude'], {
    cwd: fixture.root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHAVE_CLAUDE_CLI_PATH: fixture.executablePath,
      GITHAVE_CODEX_CLI_PATH: ''
    },
    maxBuffer: 2 * 1024 * 1024,
    shell: false,
    timeout: 10_000
  })
  return {
    calls: fs.existsSync(fixture.callsPath)
      ? fs.readFileSync(fixture.callsPath, 'utf8').trim().split('\n').filter(Boolean)
      : [],
    report: JSON.parse(result.stdout),
    status: result.status
  }
}

test('accepts one exact Homebrew cask identity before fixed version and health probes', () => {
  const fixture = createCaskFixture()
  try {
    const result = runProductionCompatibilityCli(fixture)
    assert.equal(result.status, 0)
    assert.equal(result.report.results.claude.status, 'verified')
    assert.equal(result.report.results.claude.reason, null)
    assert.deepEqual(result.calls, ['--version', 'doctor'])
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('rejects non-unique, linked, or drifted Homebrew cask identity before probes', () => {
  const scenarios = [
    { name: 'metadata_symlink', metadataSymlink: true },
    { name: 'metadata_duplicate', duplicateMetadata: true },
    { name: 'layout', caskroomName: 'NotCaskroom' },
    { name: 'binary', binaryDrift: true },
    {
      name: 'tap',
      mutateMetadata: (value) => {
        value.tap = 'other/cask'
      }
    },
    {
      name: 'token',
      mutateMetadata: (value) => {
        value.full_token = 'claude-code@latest'
      }
    },
    {
      name: 'version',
      mutateMetadata: (value) => {
        value.version = '2.1.221'
      }
    },
    {
      name: 'url',
      mutateMetadata: (value) => {
        value.url = 'https://example.test/claude'
      }
    },
    {
      name: 'sha',
      mutateMetadata: (value) => {
        value.sha256 = '0'.repeat(64)
      }
    }
  ]
  for (const scenario of scenarios) {
    const fixture = createCaskFixture(scenario)
    try {
      const result = runProductionCompatibilityCli(fixture)
      assert.equal(result.status, 1, scenario.name)
      assert.equal(
        result.report.results.claude.reason,
        'distribution_identity_unavailable',
        scenario.name
      )
      assert.deepEqual(result.calls, [], scenario.name)
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true })
    }
  }
})

const codexRepository = {
  type: 'git',
  url: 'git+https://github.com/openai/codex.git',
  directory: 'codex-cli'
}

function createCodexCompositeFixture(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-codex-composite-'))
  const scopeRoot = path.join(root, 'runtime', 'server', 'node_modules', '@openai')
  const coreRoot = path.join(scopeRoot, 'codex')
  const platformRoot = path.join(scopeRoot, 'codex-darwin-x64')
  let executablePath = path.join(
    platformRoot,
    'vendor',
    options.targetTriple ?? 'x86_64-apple-darwin',
    'bin',
    'codex'
  )
  const callsPath = path.join(root, 'probe-calls.txt')
  fs.mkdirSync(path.dirname(executablePath), { recursive: true })
  const executableBytes = Buffer.from(
    `#!/bin/sh\nprintf '%s\\n' "$1" >> '${callsPath}'\n` +
      `if [ "$1" = "--version" ]; then printf 'codex-cli 0.145.0\\n'; exit 0; fi\n` +
      `if [ "$1" = "--help" ]; then printf 'Codex CLI\\n\\nUsage: codex [OPTIONS]\\n'; exit 0; fi\n` +
      `exit 64\n`
  )
  fs.writeFileSync(executablePath, executableBytes, { mode: 0o755 })
  const artifactDigest = sha256(executableBytes)

  const corePackage = {
    name: '@openai/codex',
    version: '0.145.0',
    license: 'Apache-2.0',
    bin: { codex: 'bin/codex.js' },
    repository: structuredClone(codexRepository),
    optionalDependencies: {
      '@openai/codex-darwin-x64': 'npm:@openai/codex@0.145.0-darwin-x64'
    }
  }
  const platformPackage = {
    name: '@openai/codex',
    version: '0.145.0-darwin-x64',
    license: 'Apache-2.0',
    os: ['darwin'],
    cpu: ['x64'],
    repository: structuredClone(codexRepository)
  }
  options.mutateCore?.(corePackage)
  options.mutatePlatform?.(platformPackage)

  fs.mkdirSync(coreRoot, { recursive: true })
  const corePackagePath = path.join(coreRoot, 'package.json')
  const platformPackagePath = path.join(platformRoot, 'package.json')
  fs.writeFileSync(corePackagePath, JSON.stringify(corePackage))
  fs.writeFileSync(platformPackagePath, JSON.stringify(platformPackage))

  if (options.corePackageSymlink) {
    const external = path.join(root, 'external-core-package.json')
    fs.renameSync(corePackagePath, external)
    fs.symlinkSync(external, corePackagePath)
  }
  if (options.platformPackageSymlink) {
    const external = path.join(root, 'external-platform-package.json')
    fs.renameSync(platformPackagePath, external)
    fs.symlinkSync(external, platformPackagePath)
  }
  if (options.binarySymlink) {
    const external = path.join(root, 'external-codex')
    fs.renameSync(executablePath, external)
    fs.symlinkSync(external, executablePath)
  }
  if (options.binaryDrift) fs.appendFileSync(executablePath, '# drift\n')

  const lock = validLock()
  lock.lockRevision = '2026-08-17'
  lock.clis.codex.exactVersion = '0.145.0'
  lock.clis.codex.distribution = {
    packageName: '@openai/codex',
    publisher: 'OpenAI',
    registry: 'https://registry.npmjs.org',
    provenance: 'npm:@openai/codex@0.145.0',
    artifactDigest
  }
  lock.clis.codex.supportedPlatforms = ['darwin-arm64']
  lock.clis.codex.probes.version.outputRegex = '^codex-cli 0\\.145\\.0\\n?$'
  lock.clis.codex.probes.health = {
    argv: ['--help'],
    outputRegex: '^Codex CLI[\\s\\S]*Usage: codex[\\s\\S]*$',
    outputStream: 'stdout',
    timeoutMs: 10_000,
    maxOutputBytes: 1024 * 1024
  }
  const configDir = path.join(root, 'config')
  fs.mkdirSync(configDir)
  fs.writeFileSync(path.join(configDir, 'paperclip-agent-cli.lock.json'), JSON.stringify(lock))
  return { callsPath, executablePath, root }
}

function runProductionCodexCompatibilityCli(fixture) {
  const result = spawnSync(process.execPath, [implementationPath, '--report', '--require=codex'], {
    cwd: fixture.root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHAVE_CLAUDE_CLI_PATH: '',
      GITHAVE_CODEX_CLI_PATH: fixture.executablePath
    },
    maxBuffer: 2 * 1024 * 1024,
    shell: false,
    timeout: 10_000
  })
  return {
    calls: fs.existsSync(fixture.callsPath)
      ? fs.readFileSync(fixture.callsPath, 'utf8').trim().split('\n').filter(Boolean)
      : [],
    report: JSON.parse(result.stdout),
    status: result.status
  }
}

test('accepts only the closed bundled Codex core, platform, and binary identity before probes', () => {
  const fixture = createCodexCompositeFixture()
  try {
    const result = runProductionCodexCompatibilityCli(fixture)
    assert.equal(result.status, 0)
    assert.equal(result.report.results.codex.status, 'verified')
    assert.equal(result.report.results.codex.reason, null)
    assert.deepEqual(result.calls, ['--version', '--help'])
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('rejects linked or drifted bundled Codex composite identity before probes', () => {
  const scenarios = [
    { name: 'core_package_symlink', corePackageSymlink: true },
    { name: 'platform_package_symlink', platformPackageSymlink: true },
    { name: 'binary_symlink', binarySymlink: true },
    { name: 'target_triple', targetTriple: 'aarch64-apple-darwin' },
    { name: 'binary_digest', binaryDrift: true },
    {
      name: 'core_name',
      mutateCore: (value) => {
        value.name = '@openai/other'
      }
    },
    {
      name: 'core_version',
      mutateCore: (value) => {
        value.version = '0.145.1'
      }
    },
    {
      name: 'core_license',
      mutateCore: (value) => {
        value.license = 'MIT'
      }
    },
    {
      name: 'core_repository',
      mutateCore: (value) => {
        value.repository.url = 'https://example.test/codex'
      }
    },
    {
      name: 'core_bin',
      mutateCore: (value) => {
        value.bin.codex = 'other.js'
      }
    },
    {
      name: 'core_optional',
      mutateCore: (value) => {
        value.optionalDependencies['@openai/codex-darwin-x64'] = 'latest'
      }
    },
    {
      name: 'platform_name',
      mutatePlatform: (value) => {
        value.name = '@openai/other'
      }
    },
    {
      name: 'platform_version',
      mutatePlatform: (value) => {
        value.version = '0.145.1-darwin-x64'
      }
    },
    {
      name: 'platform_license',
      mutatePlatform: (value) => {
        value.license = 'MIT'
      }
    },
    {
      name: 'platform_repository',
      mutatePlatform: (value) => {
        value.repository.directory = 'other'
      }
    },
    {
      name: 'platform_os',
      mutatePlatform: (value) => {
        value.os = ['linux']
      }
    },
    {
      name: 'platform_cpu',
      mutatePlatform: (value) => {
        value.cpu = ['arm64']
      }
    }
  ]
  for (const scenario of scenarios) {
    const fixture = createCodexCompositeFixture(scenario)
    try {
      const result = runProductionCodexCompatibilityCli(fixture)
      assert.equal(result.status, 1, scenario.name)
      assert.equal(
        result.report.results.codex.reason,
        'distribution_identity_unavailable',
        scenario.name
      )
      assert.deepEqual(result.calls, [], scenario.name)
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true })
    }
  }
})
