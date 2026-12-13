import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { packageArtifact } from './package-artifact.mjs'
import { verifyActualPackagedHostResources } from './verify-packaged-host-resources.mjs'

const INPUT_KEYS = Object.freeze(['descriptorOut', 'offline'])
const DEPENDENCY_KEYS = Object.freeze([
  'assembleRuntime',
  'packageArtifact',
  'verifyLocks',
  'verifyPackagedHostResources'
])
const SHA256_PATTERN = /^[a-f0-9]{64}$/u

export class LocalMacReleaseError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LocalMacReleaseError'
    this.code = code
  }
}

function fail(code, message) {
  throw new LocalMacReleaseError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} is invalid`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} is not closed`)
  }
}

function validateInputs(input) {
  exactKeys(input, INPUT_KEYS, 'LOCAL_MAC_RELEASE_INPUT_INVALID', 'Local release input')
  if (
    input.offline !== true ||
    typeof input.descriptorOut !== 'string' ||
    input.descriptorOut.length === 0 ||
    input.descriptorOut.includes('\\') ||
    path.posix.isAbsolute(input.descriptorOut) ||
    path.posix.normalize(input.descriptorOut) !== input.descriptorOut ||
    input.descriptorOut
      .split('/')
      .some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    fail('LOCAL_MAC_RELEASE_INPUT_INVALID', 'Local release input is invalid')
  }
  return input
}

function validateDependencies(dependencies) {
  exactKeys(
    dependencies,
    DEPENDENCY_KEYS,
    'LOCAL_MAC_RELEASE_DEPENDENCY_INVALID',
    'Local release dependencies'
  )
  for (const key of DEPENDENCY_KEYS) {
    if (typeof dependencies[key] !== 'function' || dependencies[key].length !== 1) {
      fail('LOCAL_MAC_RELEASE_DEPENDENCY_INVALID', `Local release dependency ${key} is invalid`)
    }
  }
}

function requireStatus(receipt, status, code) {
  if (!isPlainObject(receipt) || receipt.status !== status) {
    fail(code, 'Local release stage did not reach its required status')
  }
  return receipt
}

function validateDescriptor(descriptor, manifestDigest) {
  if (
    !isPlainObject(descriptor) ||
    descriptor.platform !== 'darwin' ||
    descriptor.arch !== 'arm64' ||
    descriptor.runtimeManifestDigest !== manifestDigest ||
    !SHA256_PATTERN.test(descriptor.artifactDigest) ||
    !SHA256_PATTERN.test(descriptor.descriptorDigest) ||
    typeof descriptor.artifactPath !== 'string' ||
    !path.isAbsolute(descriptor.artifactPath) ||
    typeof descriptor.descriptorPath !== 'string' ||
    !path.isAbsolute(descriptor.descriptorPath) ||
    descriptor.support?.state !== 'LocalOnly' ||
    descriptor.support?.reason !== 'adhoc_local_distribution'
  ) {
    fail('LOCAL_MAC_RELEASE_PACKAGE_INVALID', 'Local package descriptor is invalid')
  }
  return descriptor
}

export async function runLocalMacRelease(input, dependencies) {
  const options = validateInputs(input)
  validateDependencies(dependencies)
  requireStatus(
    await dependencies.verifyLocks(Object.freeze({ offline: options.offline })),
    'Verified',
    'LOCAL_MAC_RELEASE_LOCKS_FAILED'
  )
  const assembly = requireStatus(
    await dependencies.assembleRuntime(Object.freeze({ arch: 'arm64', platform: 'darwin' })),
    'Verified',
    'LOCAL_MAC_RELEASE_ASSEMBLY_FAILED'
  )
  if (!SHA256_PATTERN.test(assembly.runtimeManifestDigest)) {
    fail('LOCAL_MAC_RELEASE_ASSEMBLY_FAILED', 'Runtime manifest digest is invalid')
  }
  const descriptor = validateDescriptor(
    await dependencies.packageArtifact(
      Object.freeze({
        arch: 'arm64',
        descriptorOut: options.descriptorOut,
        mode: 'local',
        platform: 'darwin'
      })
    ),
    assembly.runtimeManifestDigest
  )
  const packagedHost = requireStatus(
    await dependencies.verifyPackagedHostResources(
      Object.freeze({ descriptorPath: descriptor.descriptorPath, mode: 'local' })
    ),
    'Verified',
    'LOCAL_MAC_RELEASE_PACKAGED_HOST_FAILED'
  )
  if (
    packagedHost.collected !== 5 ||
    packagedHost.skipped !== 0 ||
    packagedHost.releaseEligible !== false ||
    packagedHost.evidenceClass !== 'local_packaged_actual' ||
    packagedHost.descriptorDigest !== descriptor.descriptorDigest
  ) {
    fail('LOCAL_MAC_RELEASE_PACKAGED_HOST_FAILED', 'Packaged host evidence is incomplete')
  }
  return Object.freeze({
    artifactDigest: descriptor.artifactDigest,
    artifactPath: descriptor.artifactPath,
    descriptorDigest: descriptor.descriptorDigest,
    descriptorPath: descriptor.descriptorPath,
    distribution: 'LocalOnly',
    packagedHost: Object.freeze({
      collected: packagedHost.collected,
      evidenceClass: packagedHost.evidenceClass,
      skipped: packagedHost.skipped,
      status: packagedHost.status
    }),
    releaseEligible: false,
    schemaVersion: 1,
    status: 'Verified',
    target: 'darwin-arm64',
    upgrade: Object.freeze({
      reason: 'unsupported:first_paperclip_release_no_prior_artifact',
      status: 'Unsupported'
    })
  })
}

export function parseArguments(argv) {
  if (!Array.isArray(argv)) fail('LOCAL_MAC_RELEASE_INPUT_INVALID', 'Arguments are invalid')
  const parsed = {}
  for (const argument of argv) {
    if (argument === '--offline') {
      if (parsed.offline === true) fail('LOCAL_MAC_RELEASE_INPUT_INVALID', 'Offline is duplicated')
      parsed.offline = true
      continue
    }
    const prefix = '--descriptor-out='
    if (
      typeof argument !== 'string' ||
      !argument.startsWith(prefix) ||
      argument.slice(prefix.length).length === 0 ||
      Object.hasOwn(parsed, 'descriptorOut')
    ) {
      fail('LOCAL_MAC_RELEASE_INPUT_INVALID', 'Argument is invalid')
    }
    parsed.descriptorOut = argument.slice(prefix.length)
  }
  return validateInputs(parsed)
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function closedEnvironment() {
  return Object.freeze({
    HOME: process.env.HOME ?? '',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: process.env.TMPDIR ?? '/tmp'
  })
}

function runNodeScript(repositoryRoot, script, args) {
  const result = spawnSync(process.execPath, [path.join(repositoryRoot, script), ...args], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: closedEnvironment(),
    maxBuffer: 64 * 1024 * 1024,
    shell: false
  })
  if (result.status !== 0 || result.signal !== null) {
    fail('LOCAL_MAC_RELEASE_COMMAND_FAILED', `${script} failed`)
  }
  return result
}

function productionDependencies(repositoryRoot, descriptorOut) {
  const outputDirectory = path.join(repositoryRoot, '.paperclip-dist/darwin-arm64/package')
  const runtimeRoot = path.join(repositoryRoot, '.paperclip-dist/darwin-arm64/runtime')
  const runtimeManifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
  const descriptorPath = path.join(repositoryRoot, ...descriptorOut.split('/'))
  return Object.freeze({
    async verifyLocks(input) {
      void input
      runNodeScript(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs', ['--mode=release'])
      return Object.freeze({ status: 'Verified' })
    },
    async assembleRuntime(input) {
      void input
      const verification = runNodeScript(
        repositoryRoot,
        'src/main/paperclip/runtimeManifest.js',
        ['--platform=darwin', '--arch=arm64']
      )
      let report
      try {
        report = JSON.parse(verification.stdout)
      } catch {
        fail('LOCAL_MAC_RELEASE_ASSEMBLY_FAILED', 'Runtime verification receipt is invalid')
      }
      const runtimeManifestDigest = report?.receipt?.runtimeManifestDigest
      if (
        report?.status !== 'verified' ||
        report?.target !== 'darwin-arm64' ||
        !SHA256_PATTERN.test(runtimeManifestDigest) ||
        runtimeManifestDigest !== sha256File(runtimeManifestPath)
      ) {
        fail('LOCAL_MAC_RELEASE_ASSEMBLY_FAILED', 'Runtime verification receipt drifted')
      }
      return Object.freeze({
        runtimeManifestDigest,
        status: 'Verified'
      })
    },
    async packageArtifact(input) {
      void input
      fs.mkdirSync(outputDirectory, { recursive: true, mode: 0o700 })
      fs.mkdirSync(path.dirname(descriptorPath), { recursive: true, mode: 0o700 })
      return packageArtifact(
        {
          arch: 'arm64',
          cacheDirectory: path.join(repositoryRoot, '.cache/electron-builder/darwin-arm64'),
          ccSwitchCoreRoot: process.env.GITHAVE_CC_SWITCH_CORE_ROOT ?? '',
          mode: 'local',
          outputDirectory,
          platform: 'darwin',
          repositoryRoot,
          runtimeManifestPath,
          version: '2.0.0'
        },
        { descriptorPath }
      )
    },
    async verifyPackagedHostResources(input) {
      void input
      return verifyActualPackagedHostResources({ artifactDescriptorPath: descriptorPath })
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2))
    const repositoryRoot = path.resolve(import.meta.dirname, '../..')
    const descriptorPath = path.resolve(repositoryRoot, ...options.descriptorOut.split('/'))
    if (!descriptorPath.startsWith(`${repositoryRoot}${path.sep}`)) {
      fail('LOCAL_MAC_RELEASE_INPUT_INVALID', 'Descriptor output escaped the repository')
    }
    const receipt = await runLocalMacRelease(
      options,
      productionDependencies(repositoryRoot, options.descriptorOut)
    )
    process.stdout.write(`${JSON.stringify(receipt)}\n`)
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        code: error?.code ?? 'LOCAL_MAC_RELEASE_FAILED',
        diagnostic: typeof error?.diagnostic === 'string' ? error.diagnostic : null,
        message: typeof error?.message === 'string' ? error.message : 'Local release failed',
        status: 'Fail'
      })}\n`
    )
    process.exitCode = 1
  }
}
