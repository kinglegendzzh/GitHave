import assert from 'node:assert/strict'
import crypto from 'node:crypto'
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
const repositoryCapabilityLockPath = path.join(
  repositoryRoot,
  'config/paperclip-agent-cli.lock.json'
)
const implementation = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const evidence = (character) => character.repeat(64)

function capabilities(character) {
  return [
    'managed_run',
    'session_continuity',
    'cancel',
    'tool_events',
    'cost',
    'skills',
    'verification'
  ].map((capabilityId) => ({ capabilityId, evidenceDigest: evidence(character) }))
}

function capabilityEntry(cliId, character) {
  const claude = cliId === 'claude'
  return {
    cliId,
    compatibilityMode: 'capability_probe',
    distributionPolicy: {
      packageName: claude ? 'homebrew-cask/claude-code' : '@openai/codex',
      publisher: claude ? 'Anthropic' : 'OpenAI',
      registry: claude ? 'https://downloads.claude.ai' : 'https://registry.npmjs.org',
      provenancePrefix: claude ? 'homebrew-cask:claude-code' : 'npm:@openai/codex'
    },
    supportedPlatforms: ['darwin-arm64'],
    probes: {
      version: {
        argv: ['--version'],
        outputRegex: claude
          ? '^(?<version>(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)) \\(Claude Code\\)\\n?$'
          : '^codex-cli (?<version>(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*))\\n?$',
        outputStream: 'stdout',
        timeoutMs: 5_000,
        maxOutputBytes: 8_192
      },
      health: {
        argv: ['--help'],
        outputRegex: claude
          ? '^Usage: claude[\\s\\S]*Commands:[\\s\\S]*$'
          : '^Codex CLI[\\s\\S]*Usage: codex[\\s\\S]*$',
        outputStream: 'stdout',
        timeoutMs: 10_000,
        maxOutputBytes: 1_048_576
      }
    },
    capabilities: capabilities(character),
    adapterVersion: `paperclip-${cliId}-local-0.3.1`,
    sessionCodecVersion: `${cliId}-session-1`,
    testedAt: '2026-08-22T00:00:00.000Z',
    evidenceDigest: evidence(character)
  }
}

function capabilityLock() {
  return {
    schemaVersion: 2,
    lockRevision: '2026-08-22',
    clis: {
      claude: capabilityEntry('claude', 'a'),
      codex: capabilityEntry('codex', 'b')
    }
  }
}

test('accepts capability policy v2 without an exact version admission constant', () => {
  const lock = implementation.validateAgentCliCompatibilityLock(capabilityLock())
  assert.equal(lock.schemaVersion, 2)
  assert.equal(lock.clis.claude.compatibilityMode, 'capability_probe')
  assert.equal(Object.hasOwn(lock.clis.claude, 'exactVersion'), false)
  assert.equal(Object.hasOwn(lock.clis.claude.distributionPolicy, 'artifactDigest'), false)
  assert.equal(Object.isFrozen(lock.clis.claude.distributionPolicy), true)

  for (const mutate of [
    (value) => {
      value.clis.claude.compatibilityMode = 'trust_any_version'
    },
    (value) => {
      value.clis.claude.probes.version.outputRegex = '^.*$'
    },
    (value) => {
      value.clis.claude.distributionPolicy.provenancePrefix = 'latest'
    }
  ]) {
    const candidate = capabilityLock()
    mutate(candidate)
    assert.throws(
      () => implementation.validateAgentCliCompatibilityLock(candidate),
      (error) => error?.code === 'CLI_COMPATIBILITY_LOCK_INVALID'
    )
  }
})

test('derives the actual semantic version and digest from successful capability probes', async () => {
  const lock = capabilityLock()
  const executableBytes = Buffer.from('claude 2.1.226 fixture')
  const distribution = {
    packageName: 'homebrew-cask/claude-code',
    publisher: 'Anthropic',
    registry: 'https://downloads.claude.ai',
    provenance: 'homebrew-cask:claude-code@2.1.226',
    artifactDigest: sha256(executableBytes)
  }
  const calls = []
  const driver = {
    async locate() {
      return { executablePath: '/opt/vendor/claude', distribution }
    },
    async run(input) {
      calls.push(input.argv)
      return input.argv[0] === '--version'
        ? { exitCode: 0, signal: null, stdout: '2.1.226 (Claude Code)\n', stderr: '' }
        : {
            exitCode: 0,
            signal: null,
            stdout: 'Usage: claude [options] [command]\nCommands:\n  help\n',
            stderr: ''
          }
    }
  }
  const result = await implementation.probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver
  })
  assert.equal(result.status, 'verified')
  assert.equal(result.exactVersion, '2.1.226')
  assert.equal(result.distribution.artifactDigest, sha256(executableBytes))
  assert.deepEqual(calls, [['--version'], ['--help']])

  const mismatched = structuredClone(distribution)
  mismatched.provenance = 'homebrew-cask:claude-code@2.1.225'
  const rejected = await implementation.probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: {
      ...driver,
      async locate() {
        return { executablePath: '/opt/vendor/claude', distribution: mismatched }
      }
    }
  })
  assert.equal(rejected.status, 'external_prerequisite')
  assert.equal(rejected.reason, 'distribution_version_mismatch')
})

test('repository Claude health policy requires the strict managed tool-surface flags', async () => {
  const lock = implementation.validateAgentCliCompatibilityLock(
    JSON.parse(fs.readFileSync(repositoryCapabilityLockPath, 'utf8'))
  )
  const executableBytes = Buffer.from('claude 2.1.226 strict tool-surface fixture')
  const distribution = {
    packageName: 'homebrew-cask/claude-code',
    publisher: 'Anthropic',
    registry: 'https://downloads.claude.ai',
    provenance: 'homebrew-cask:claude-code@2.1.226',
    artifactDigest: sha256(executableBytes)
  }
  const driverForHelp = (help) => ({
    async locate() {
      return { executablePath: '/opt/vendor/claude', distribution }
    },
    async run(input) {
      return input.argv[0] === '--version'
        ? { exitCode: 0, signal: null, stdout: '2.1.226 (Claude Code)\n', stderr: '' }
        : { exitCode: 0, signal: null, stdout: help, stderr: '' }
    }
  })

  const missingStrictSurface = await implementation.probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: driverForHelp(
      'Usage: claude [options] [command] [prompt]\nCommands:\n  update|upgrade\n'
    )
  })
  assert.equal(missingStrictSurface.status, 'external_prerequisite')
  assert.equal(missingStrictSurface.reason, 'health_output_mismatch')

  const verified = await implementation.probeAgentCliCompatibility(lock, {
    cliId: 'claude',
    platform: 'darwin-arm64',
    driver: driverForHelp(
      'Usage: claude [options] [command] [prompt]\n' +
        '  --tools <tools>\n' +
        '  --disallowedTools <tools...>\n' +
        'Commands:\n  update|upgrade\n'
    )
  })
  assert.equal(verified.status, 'verified')
})

test('selects the highest verified semantic-version cask directory without PATH lookup', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-capability-cask-'))
  try {
    for (const version of ['2.1.9', '2.1.226', '2.1.42']) {
      const executable = path.join(root, 'claude-code', version, 'claude')
      fs.mkdirSync(path.dirname(executable), { recursive: true })
      fs.writeFileSync(executable, version, { mode: 0o755 })
    }
    fs.mkdirSync(path.join(root, 'claude-code', 'latest'))
    assert.equal(
      implementation.discoverClaudeCaskCandidate(root),
      path.join(root, 'claude-code', '2.1.226', 'claude')
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('repository schema v3 probes every registry agent CLI and rejects output drift', async () => {
  const lock = implementation.validateAgentCliCompatibilityLock(
    JSON.parse(fs.readFileSync(repositoryCapabilityLockPath, 'utf8'))
  )
  assert.equal(lock.schemaVersion, 3)
  assert.deepEqual(Object.keys(lock.clis).sort(), ['claude', 'codex', 'hermes', 'opencode', 'pi'])

  const fixtures = {
    opencode: {
      version: '1.17.18\n',
      health:
        'OpenCode\n\nUsage: opencode [command] [flags]\n\nCommands:\n  opencode run\n\n  --version\n'
    },
    pi: {
      version: '0.83.0\n',
      health: 'Usage:\n  pi [options] [prompt]\n\n  -v, --version  Show version\n'
    },
    hermes: {
      version:
        'Hermes Agent v0.20.4 (2026.8.18) · upstream fc9cbc8\n' +
        'Install directory: /opt/hermes\nPython: 3.11.15\nOpenAI SDK: 2.0.0\n',
      health: 'usage: hermes [-h] [--version] {chat,doctor,setup}\n'
    }
  }

  for (const [cliId, fixture] of Object.entries(fixtures)) {
    const entry = lock.clis[cliId]
    const version = entry.probes.version.outputRegex.includes('Hermes Agent')
      ? '0.20.4'
      : fixture.version.trim()
    const distribution = {
      packageName: entry.distributionPolicy.packageName,
      publisher: entry.distributionPolicy.publisher,
      registry: entry.distributionPolicy.registry,
      provenance: `${entry.distributionPolicy.provenancePrefix}@${version}`,
      artifactDigest: sha256(Buffer.from(`${cliId}-${version}`))
    }
    const calls = []
    const driver = {
      async locate(input) {
        calls.push({ kind: 'locate', input })
        return { executablePath: `/opt/githave/${cliId}`, distribution }
      },
      async run(input) {
        calls.push({ kind: 'run', input })
        const isVersionProbe = input.argv[0] === '--version'
        const healthOnStderr = entry.probes.health.outputStream === 'stderr'
        return {
          exitCode: 0,
          signal: null,
          stdout:
            isVersionProbe || !healthOnStderr
              ? isVersionProbe
                ? fixture.version
                : fixture.health
              : '',
          stderr: !isVersionProbe && healthOnStderr ? fixture.health : ''
        }
      }
    }
    const verified = await implementation.probeAgentCliCompatibility(lock, {
      cliId,
      platform: 'darwin-arm64',
      driver
    })
    assert.equal(verified.status, 'verified', cliId)
    assert.equal(verified.exactVersion, version, cliId)
    assert.deepEqual(
      calls.map((call) => call.kind),
      ['locate', 'run', 'run'],
      cliId
    )

    const drifted = await implementation.probeAgentCliCompatibility(lock, {
      cliId,
      platform: 'darwin-arm64',
      driver: {
        ...driver,
        async run(input) {
          const isVersionProbe = input.argv[0] === '--version'
          const healthOnStderr = entry.probes.health.outputStream === 'stderr'
          return {
            exitCode: 0,
            signal: null,
            stdout: isVersionProbe ? 'unexpected version\n' : healthOnStderr ? '' : fixture.health,
            stderr: !isVersionProbe && healthOnStderr ? fixture.health : ''
          }
        }
      }
    })
    assert.equal(drifted.status, 'external_prerequisite', cliId)
    assert.equal(drifted.reason, 'version_output_mismatch', cliId)
  }
})

test('production composition treats repository schema v3 as capability policy', () => {
  const lock = JSON.parse(fs.readFileSync(repositoryCapabilityLockPath, 'utf8'))
  const platform = 'darwin'
  const arch = 'arm64'
  const codexRelativePath =
    'server/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex'

  assert.doesNotThrow(() => {
    const composition = implementation.createProductionManagedCliAuthorityComposition({
      compatibilityLock: lock,
      runtimeManifest: {
        platform,
        arch,
        files: [{ path: codexRelativePath, executable: true }]
      },
      runtimeRoot: '/opt/githave/paperclip-runtime',
      target: { platform, arch }
    })
    assert.deepEqual(composition, { schemaVersion: 1, status: 'configured' })
  })
})
