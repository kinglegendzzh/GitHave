import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/package-artifact.mjs')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06L must provide scripts/paperclip/package-artifact.mjs'
)

const { createPackageArtifactPlan, packageArtifact, parseArguments } = await import(
  pathToFileURL(implementationPath).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function writeCacheManifest(cacheDirectory, target) {
  const relativePath = 'electron/v35.1.4/electron.zip'
  const absolutePath = path.join(cacheDirectory, relativePath)
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true })
  const bytes = Buffer.from(`locked builder cache for ${target}\n`)
  fs.writeFileSync(absolutePath, bytes)
  const unsigned = {
    files: [{ path: relativePath, sha256: sha256(bytes), size: bytes.length }],
    schemaVersion: 1,
    target
  }
  fs.writeFileSync(
    path.join(cacheDirectory, '.githave-paperclip-cache-manifest.json'),
    `${JSON.stringify({ ...unsigned, manifestDigest: sha256(canonicalJson(unsigned)) })}\n`
  )
}

function createInputs(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-package-wrapper-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const outputDirectory = path.join(root, 'out')
  const cacheDirectory = path.join(root, 'offline-cache')
  const ccSwitchCoreRoot = path.join(root, 'cc-switch-core')
  fs.mkdirSync(outputDirectory)
  fs.mkdirSync(cacheDirectory)
  fs.mkdirSync(ccSwitchCoreRoot)
  const runtimeManifestPath = path.join(root, 'runtime-manifest.json')
  fs.writeFileSync(
    runtimeManifestPath,
    `${JSON.stringify({ manifestSchemaVersion: 1, target: 'fixture' })}\n`
  )
  const inputs = {
    arch: 'x64',
    cacheDirectory,
    ccSwitchCoreRoot,
    mode: 'development',
    outputDirectory,
    platform: 'linux',
    repositoryRoot,
    runtimeManifestPath,
    version: '2.0.0',
    ...overrides
  }
  writeCacheManifest(cacheDirectory, `${inputs.platform}-${inputs.arch}`)
  return inputs
}

function asPlatform(platform, callback) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { configurable: true, value: platform })
  try {
    return callback()
  } finally {
    Object.defineProperty(process, 'platform', original)
  }
}

test('builds a fixed offline invocation from the locked repository toolchain', (t) => {
  const inputs = createInputs(t)
  const plan = createPackageArtifactPlan(inputs)
  assert.equal(plan.artifactName, 'GitHave-Paperclip-2.0.0-linux-x64.AppImage')
  assert.equal(plan.artifactPath, path.join(inputs.outputDirectory, plan.artifactName))
  assert.equal(plan.command.executable, process.execPath)
  assert.equal(
    plan.command.argv[0],
    path.join(repositoryRoot, 'node_modules/electron-builder/cli.js')
  )
  assert.equal(plan.command.argv.includes('--linux=AppImage'), true)
  assert.equal(plan.command.argv.includes('--linux'), false)
  assert.equal(
    plan.command.argv.includes(`--config.appImage.artifactName=${plan.artifactName}`),
    true
  )
  assert.equal(plan.command.argv.some((value) => value.startsWith('--config.artifactName=')), false)
  assert.equal(plan.command.argv.includes('--x64'), true)
  assert.equal(plan.command.argv.includes('--publish'), true)
  assert.equal(plan.command.argv.includes('never'), true)
  assert.equal(plan.command.cwd, repositoryRoot)
  assert.equal(plan.command.shell, false)
  assert.deepEqual(plan.command.env, {
    ALL_PROXY: 'http://127.0.0.1:9',
    CI: 'true',
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    ELECTRON_CACHE: inputs.cacheDirectory,
    ELECTRON_BUILDER_CACHE: inputs.cacheDirectory,
    GITHAVE_CC_SWITCH_CORE_ROOT: inputs.ccSwitchCoreRoot,
    GITHAVE_PAPERCLIP_PACKAGE_STAGING_ROOT: path.join(
      inputs.outputDirectory,
      '.paperclip-package-tmp'
    ),
    HTTPS_PROXY: 'http://127.0.0.1:9',
    HTTP_PROXY: 'http://127.0.0.1:9',
    NODE_OPTIONS: `--import=${path.join(repositoryRoot, 'scripts/paperclip/deny-build-network.mjs')}`,
    NO_PROXY: '',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: path.join(inputs.outputDirectory, '.paperclip-package-tmp'),
    npm_config_offline: 'true'
  })
  assert.match(plan.offlineCacheDigest, /^[a-f0-9]{64}$/u)
  assert.equal(JSON.stringify(plan).includes('npx'), false)
  assert.equal(JSON.stringify(plan).includes('npm prune'), false)
})

test('emits one descriptor from the explicit Linux artifact without directory discovery', (t) => {
  const inputs = createInputs(t)
  const calls = []
  const bytes = Buffer.from('actual linux x64 appimage fixture\n')
  const descriptor = asPlatform('linux', () =>
    packageArtifact(inputs, {
      commandRunner(plan) {
        calls.push(plan)
        assert.equal(fs.statSync(plan.command.env.TMPDIR).isDirectory(), true)
        fs.writeFileSync(plan.artifactPath, bytes)
        fs.writeFileSync(path.join(inputs.outputDirectory, 'decoy-latest.AppImage'), 'decoy')
        return { signal: null, status: 0 }
      }
    })
  )
  assert.equal(calls.length, 1)
  assert.equal(fs.existsSync(calls[0].command.env.TMPDIR), false)
  assert.equal(descriptor.artifactDigest, sha256(bytes))
  assert.equal(descriptor.artifactName, 'GitHave-Paperclip-2.0.0-linux-x64.AppImage')
  assert.equal(descriptor.artifactPath, calls[0].artifactPath)
  assert.equal(descriptor.artifactType, 'appimage')
  assert.equal(descriptor.arch, 'x64')
  assert.equal(descriptor.platform, 'linux')
  assert.equal(descriptor.fileIdentity.platform, 'linux')
  assert.equal(descriptor.fileIdentity.size, bytes.length)
  assert.equal(descriptor.evidenceClass, 'actual_packaging')
  assert.deepEqual(descriptor.support, {
    reason: 'publisher_evidence_not_verified',
    state: 'Unknown'
  })
  assert.equal(
    descriptor.runtimeManifestDigest,
    sha256(fs.readFileSync(inputs.runtimeManifestPath))
  )
  assert.match(descriptor.builderToolchainDigest, /^[a-f0-9]{64}$/u)
  assert.match(descriptor.descriptorDigest, /^[a-f0-9]{64}$/u)
  assert.equal(fs.existsSync(descriptor.descriptorPath), true)
  assert.deepEqual(JSON.parse(fs.readFileSync(descriptor.descriptorPath, 'utf8')), descriptor)
})

test('writes the descriptor exactly once at the caller-owned explicit path', (t) => {
  const inputs = createInputs(t)
  const descriptorDirectory = path.join(path.dirname(inputs.outputDirectory), 'descriptor-output')
  const descriptorPath = path.join(descriptorDirectory, 'linux-x64-artifact.json')
  fs.mkdirSync(descriptorDirectory)
  const descriptor = asPlatform('linux', () =>
    packageArtifact(inputs, {
      commandRunner(plan) {
        fs.writeFileSync(plan.artifactPath, 'explicit descriptor path artifact\n')
        return { signal: null, status: 0 }
      },
      descriptorPath
    })
  )
  assert.equal(descriptor.descriptorPath, descriptorPath)
  assert.equal(fs.existsSync(descriptorPath), true)
  assert.equal(fs.existsSync(`${descriptor.artifactPath}.descriptor.json`), false)
  assert.deepEqual(JSON.parse(fs.readFileSync(descriptorPath, 'utf8')), descriptor)

  const replayInputs = createInputs(t)
  assert.throws(
    () =>
      packageArtifact(replayInputs, {
        commandRunner(plan) {
          fs.writeFileSync(plan.artifactPath, 'descriptor replay artifact\n')
          return { signal: null, status: 0 }
        },
        descriptorPath
      }),
    (error) => error?.code === 'PACKAGE_ARTIFACT_OUTPUT_INVALID'
  )
})

test('keeps unsigned or unnotarized Darwin packaging unsupported', (t) => {
  const inputs = createInputs(t, {
    arch: 'arm64',
    platform: 'darwin'
  })
  let observedPlan
  const descriptor = asPlatform('darwin', () =>
    packageArtifact(inputs, {
      commandRunner(plan) {
        observedPlan = plan
        fs.writeFileSync(plan.artifactPath, 'ad-hoc darwin artifact\n')
        return { signal: null, status: 0 }
      }
    })
  )
  assert.equal(
    observedPlan.command.argv.includes(`--config.dmg.artifactName=${observedPlan.artifactName}`),
    true
  )
  assert.equal(descriptor.artifactName.endsWith('-darwin-arm64.dmg'), true)
  assert.deepEqual(descriptor.support, {
    reason: 'publisher_evidence_not_verified',
    state: 'Unsupported'
  })
})

test('fails closed before evidence for invalid inputs, command failure, or missing exact output', (t) => {
  const inputs = createInputs(t)
  for (const mutation of [
    { arch: 'ia32' },
    { platform: 'darwin-universal' },
    { platform: 'win32', arch: 'arm64' },
    { version: 'latest' },
    { outputDirectory: 'relative-out' },
    { cacheDirectory: 'relative-cache' },
    { ccSwitchCoreRoot: 'relative-core' },
    { runtimeManifestPath: 'relative-manifest.json' }
  ]) {
    assert.throws(
      () => createPackageArtifactPlan({ ...inputs, ...mutation }),
      (error) => error?.code === 'PACKAGE_ARTIFACT_INPUT_INVALID'
    )
  }
  assert.throws(
    () =>
      packageArtifact(inputs, {
        commandRunner() {
          return { signal: null, status: 2, stderr: `${inputs.repositoryRoot}: builder exploded\n` }
        }
      }),
    (error) =>
      error?.code === 'PACKAGE_ARTIFACT_BUILD_FAILED' &&
      error?.diagnostic === '<repository>: builder exploded'
  )

  for (const scenario of ['tamper', 'unlisted', 'symlink']) {
    const closedInputs = createInputs(t)
    const lockedFile = path.join(closedInputs.cacheDirectory, 'electron/v35.1.4/electron.zip')
    if (scenario === 'tamper') fs.appendFileSync(lockedFile, 'tamper')
    if (scenario === 'unlisted') fs.writeFileSync(path.join(closedInputs.cacheDirectory, 'extra'), 'x')
    if (scenario === 'symlink') {
      fs.symlinkSync(lockedFile, path.join(closedInputs.cacheDirectory, 'alias'))
    }
    assert.throws(
      () => createPackageArtifactPlan(closedInputs),
      (error) => error?.code === 'PACKAGE_ARTIFACT_CACHE_INVALID'
    )
  }

  const mutatedCache = createInputs(t)
  assert.throws(
    () =>
      packageArtifact(mutatedCache, {
        commandRunner(plan) {
          fs.appendFileSync(
            path.join(mutatedCache.cacheDirectory, 'electron/v35.1.4/electron.zip'),
            'post-plan mutation'
          )
          fs.writeFileSync(plan.artifactPath, 'artifact from mutated cache')
          return { signal: null, status: 0 }
        }
      }),
    (error) => error?.code === 'PACKAGE_ARTIFACT_CACHE_INVALID'
  )
  assert.throws(
    () =>
      packageArtifact(inputs, {
        commandRunner() {
          return { signal: null, status: 0 }
        }
      }),
    (error) => error?.code === 'PACKAGE_ARTIFACT_OUTPUT_INVALID'
  )
})

test('accepts only the closed CLI and contains no mutable builder fallback', () => {
  assert.deepEqual(
    parseArguments([
      '--platform=linux',
      '--arch=x64',
      '--version=2.0.0',
      '--mode=development',
      '--runtime-manifest=/tmp/runtime.json',
      '--output-directory=/tmp/out',
      '--cache-directory=/tmp/cache',
      '--cc-switch-core-root=/tmp/cc-switch-core'
    ]),
    {
      arch: 'x64',
      cacheDirectory: '/tmp/cache',
      ccSwitchCoreRoot: '/tmp/cc-switch-core',
      mode: 'development',
      outputDirectory: '/tmp/out',
      platform: 'linux',
      runtimeManifestPath: '/tmp/runtime.json',
      version: '2.0.0'
    }
  )
  for (const argv of [
    [],
    ['--platform=linux'],
    ['--platform=linux', '--arch=x64', '--version=latest'],
    ['--platform=linux', '--arch=x64', '--version=2.0.0', '--network'],
    ['--platform=linux', '--arch=x64', '--version=2.0.0', '--builder=npx']
  ]) {
    assert.throws(() => parseArguments(argv))
  }
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /npx|--yes|latest|npm\s+prune|spawnSync\(['"]electron-builder|execSync|shell\s*:\s*true|glob|https?:\/\/(?!127\.0\.0\.1:9)/iu
  )
  const builderConfig = fs.readFileSync(path.join(repositoryRoot, 'electron-builder.yml'), 'utf8')
  assert.doesNotMatch(builderConfig, /^electronDownload:|^\s+mirror:\s*https?:/mu)
})
