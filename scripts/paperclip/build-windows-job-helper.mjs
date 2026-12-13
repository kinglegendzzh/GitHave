#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  selectRuntimeInput,
  validateRuntimeInputLock
} from '../../src/main/paperclip/runtimeInputLock.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const THUMBPRINT_PATTERN = /^[A-F0-9]{40}$/
const EXPECTED_IMPORTS = Object.freeze(['BCRYPT.dll', 'KERNEL32.dll'])
const SOURCE_PATH = 'native/paperclip-job-object-helper/main.cc'
const MAX_ARTIFACT_BYTES = 16 * 1024 * 1024
const REQUIRED_DRIVER_METHODS = Object.freeze([
  'inspectRunnerImage',
  'inspectToolchain',
  'compile',
  'sign',
  'inspectPe'
])

export class WindowsJobHelperBuildError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'WindowsJobHelperBuildError'
    this.code = code
  }
}

function fail(code, message) {
  throw new WindowsJobHelperBuildError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sameRecord(left, right, keys) {
  return keys.every((key) => left[key] === right[key])
}

function frozenCopy(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(frozenCopy))
  if (isPlainObject(value)) {
    return Object.freeze(
      Object.fromEntries(Object.entries(value).map(([key, child]) => [key, frozenCopy(child)]))
    )
  }
  return value
}

function validateArguments({ repositoryRoot, runtimeInputLock, offline, driver }) {
  if (
    typeof repositoryRoot !== 'string' ||
    !path.isAbsolute(repositoryRoot) ||
    !isPlainObject(runtimeInputLock) ||
    offline !== true ||
    !isPlainObject(driver) ||
    REQUIRED_DRIVER_METHODS.some((method) => typeof driver[method] !== 'function')
  ) {
    fail('WINDOWS_HELPER_BUILD_ARGUMENTS_INVALID', 'Candidate build arguments are invalid')
  }
}

function readReviewedSource(repositoryRoot, source) {
  if (source.path !== SOURCE_PATH) {
    fail('WINDOWS_HELPER_SOURCE_DIGEST_MISMATCH', 'Helper source path is not reviewed')
  }
  const sourceFile = path.join(repositoryRoot, ...SOURCE_PATH.split('/'))
  let stats
  let bytes
  try {
    stats = fs.lstatSync(sourceFile)
    bytes = fs.readFileSync(sourceFile)
  } catch {
    fail('WINDOWS_HELPER_SOURCE_DIGEST_MISMATCH', 'Reviewed helper source is unavailable')
  }
  if (
    !stats.isFile() ||
    stats.isSymbolicLink() ||
    bytes.length === 0 ||
    sha256(bytes) !== source.sha256
  ) {
    fail('WINDOWS_HELPER_SOURCE_DIGEST_MISMATCH', 'Reviewed helper source bytes drifted')
  }
  return bytes
}

async function verifyRunnerImage(driver, expected) {
  let actual
  try {
    actual = await driver.inspectRunnerImage(frozenCopy(expected))
  } catch {
    actual = null
  }
  const fields = [
    'repository',
    'tag',
    'commit',
    'imageVersion',
    'manifestPath',
    'manifestSha256'
  ]
  if (
    !isPlainObject(actual) ||
    !Buffer.isBuffer(actual.manifestBytes) ||
    !sameRecord(actual, expected, fields) ||
    sha256(actual.manifestBytes) !== expected.manifestSha256
  ) {
    fail('WINDOWS_HELPER_RUNNER_IDENTITY_MISMATCH', 'Windows runner identity drifted')
  }
}

function validateToolBinary(value, expected, includeIdentity) {
  const expectedKeys = includeIdentity
    ? ['family', 'componentId', 'version', 'executable', 'sha256']
    : ['executable', 'sha256']
  exactKeys(
    value,
    expectedKeys,
    'WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH',
    'tool binary'
  )
  if (
    (includeIdentity &&
      !sameRecord(value, expected, ['family', 'componentId', 'version'])) ||
    !path.win32.isAbsolute(value.executable) ||
    /(?:^|[\\/])(?:latest|current)(?:[\\/]|$)/i.test(value.executable) ||
    !SHA256_PATTERN.test(value.sha256)
  ) {
    fail('WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH', 'Tool binary identity drifted')
  }
}

async function verifyToolchain(driver, expected) {
  let actual
  try {
    actual = await driver.inspectToolchain(frozenCopy(expected))
  } catch {
    actual = null
  }
  exactKeys(
    actual,
    ['compiler', 'linker', 'headers', 'libraries', 'windowsSdk'],
    'WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH',
    'toolchain evidence'
  )
  validateToolBinary(actual.compiler, expected.compiler, true)
  validateToolBinary(actual.linker, null, false)
  exactKeys(
    actual.headers,
    ['sha256'],
    'WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH',
    'header evidence'
  )
  exactKeys(
    actual.libraries,
    ['sha256'],
    'WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH',
    'library evidence'
  )
  exactKeys(
    actual.windowsSdk,
    ['componentId', 'version', 'packageVersion'],
    'WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH',
    'Windows SDK evidence'
  )
  if (
    !SHA256_PATTERN.test(actual.headers.sha256) ||
    !SHA256_PATTERN.test(actual.libraries.sha256) ||
    !sameRecord(actual.windowsSdk, expected.windowsSdk, [
      'componentId',
      'version',
      'packageVersion'
    ])
  ) {
    fail('WINDOWS_HELPER_TOOLCHAIN_IDENTITY_MISMATCH', 'MSVC or Windows SDK identity drifted')
  }
  return actual
}

function compileInvocation(repositoryRoot, toolchain) {
  return Object.freeze({
    command: toolchain.compiler.executable,
    args: Object.freeze([
      '/nologo',
      '/std:c++20',
      '/permissive-',
      '/W4',
      '/WX',
      '/O2',
      '/MT',
      '/guard:cf',
      '/Brepro',
      '/DUNICODE',
      '/D_UNICODE',
      SOURCE_PATH,
      '/Fe:.cache/paperclip/windows-job-helper/paperclip-job-object-helper.candidate.exe',
      '/Fd:.cache/paperclip/windows-job-helper/paperclip-job-object-helper.candidate.pdb',
      '/link',
      '/INCREMENTAL:NO',
      '/DYNAMICBASE',
      '/NXCOMPAT',
      '/OPT:REF',
      '/OPT:ICF',
      'bcrypt.lib'
    ]),
    cwd: repositoryRoot,
    env: Object.freeze({}),
    offline: true,
    shell: false
  })
}

function validateCompileResult(result) {
  if (
    !isPlainObject(result) ||
    result.exitCode !== 0 ||
    !Buffer.isBuffer(result.artifactBytes) ||
    result.artifactBytes.length === 0 ||
    result.artifactBytes.length > MAX_ARTIFACT_BYTES ||
    !SHA256_PATTERN.test(result.pdbSha256)
  ) {
    fail('WINDOWS_HELPER_BUILD_FAILED', 'Hermetic helper compilation failed')
  }
  return result
}

function validateSignature(result) {
  if (
    !isPlainObject(result) ||
    !Buffer.isBuffer(result.artifactBytes) ||
    result.artifactBytes.length === 0 ||
    result.artifactBytes.length > MAX_ARTIFACT_BYTES ||
    !isPlainObject(result.signature) ||
    result.signature.status !== 'valid' ||
    typeof result.signature.publisher !== 'string' ||
    result.signature.publisher.length === 0 ||
    !THUMBPRINT_PATTERN.test(result.signature.publisherThumbprint) ||
    typeof result.signature.timestamp !== 'string' ||
    !Number.isFinite(Date.parse(result.signature.timestamp))
  ) {
    fail('WINDOWS_HELPER_SIGNATURE_FAILED', 'Official Authenticode signature is unavailable')
  }
  return result
}

function validatePe(inspection) {
  if (
    !isPlainObject(inspection) ||
    inspection.format !== 'pe' ||
    inspection.machine !== 'AMD64' ||
    inspection.abi !== 'x64-pc-windows-msvc'
  ) {
    fail('WINDOWS_HELPER_PE_IDENTITY_MISMATCH', 'Signed helper is not x64 PE/MSVC')
  }
  if (
    !Array.isArray(inspection.imports) ||
    inspection.imports.length !== EXPECTED_IMPORTS.length ||
    inspection.imports.some((entry, index) => entry !== EXPECTED_IMPORTS[index])
  ) {
    fail('WINDOWS_HELPER_DEPENDENCY_MISMATCH', 'Signed helper imports unreviewed libraries')
  }
  return inspection
}

export async function buildWindowsJobHelperCandidate({
  repositoryRoot,
  runtimeInputLock,
  offline,
  driver
} = {}) {
  validateArguments({ repositoryRoot, runtimeInputLock, offline, driver })
  let validatedLock
  let runtimeInput
  try {
    validatedLock = validateRuntimeInputLock(structuredClone(runtimeInputLock))
    runtimeInput = selectRuntimeInput(validatedLock, { platform: 'win32', arch: 'x64' })
  } catch {
    fail('WINDOWS_HELPER_RUNTIME_LOCK_INVALID', 'Windows runtime input lock is invalid')
  }
  const helper = runtimeInput.processTree.helper
  if (helper.state !== 'unfinalized') {
    fail('WINDOWS_HELPER_RUNTIME_LOCK_INVALID', 'Candidate build requires an unfinalized lock')
  }
  readReviewedSource(repositoryRoot, helper.source)
  await verifyRunnerImage(driver, helper.buildToolchain.runnerImage)
  const toolchain = await verifyToolchain(driver, helper.buildToolchain)

  let compiled
  try {
    compiled = validateCompileResult(await driver.compile(compileInvocation(repositoryRoot, toolchain)))
  } catch (error) {
    if (error instanceof WindowsJobHelperBuildError) throw error
    fail('WINDOWS_HELPER_BUILD_FAILED', 'Hermetic helper compilation failed')
  }
  const unsignedSha256 = sha256(compiled.artifactBytes)
  let signed
  try {
    signed = validateSignature(
      await driver.sign({
        artifactBytes: compiled.artifactBytes,
        unsignedSha256,
        policy: frozenCopy(helper.candidatePolicy)
      })
    )
  } catch (error) {
    if (error instanceof WindowsJobHelperBuildError) throw error
    fail('WINDOWS_HELPER_SIGNATURE_FAILED', 'Official Authenticode signature is unavailable')
  }
  let binary
  try {
    binary = validatePe(await driver.inspectPe({ artifactBytes: signed.artifactBytes }))
  } catch (error) {
    if (error instanceof WindowsJobHelperBuildError) throw error
    fail('WINDOWS_HELPER_PE_IDENTITY_MISMATCH', 'Signed helper PE inspection failed')
  }

  return frozenCopy({
    schemaVersion: 1,
    status: 'signed_candidate_verified',
    target: 'win32-x64',
    source: helper.source,
    protocolVersion: helper.protocolVersion,
    runnerImage: helper.buildToolchain.runnerImage,
    toolchain: {
      compiler: {
        family: toolchain.compiler.family,
        componentId: toolchain.compiler.componentId,
        version: toolchain.compiler.version,
        sha256: toolchain.compiler.sha256
      },
      linker: { sha256: toolchain.linker.sha256 },
      headers: { sha256: toolchain.headers.sha256 },
      libraries: { sha256: toolchain.libraries.sha256 },
      windowsSdk: toolchain.windowsSdk
    },
    unsignedArtifact: {
      sha256: unsignedSha256,
      size: compiled.artifactBytes.length
    },
    signedArtifact: {
      sha256: sha256(signed.artifactBytes),
      size: signed.artifactBytes.length
    },
    pdbSha256: compiled.pdbSha256,
    binary: {
      format: binary.format,
      machine: binary.machine,
      abi: binary.abi,
      imports: [...binary.imports]
    },
    signature: signed.signature
  })
}

async function main() {
  fail(
    'WINDOWS_HELPER_PLATFORM_DRIVER_REQUIRED',
    'Candidate builds require the fixed win32-x64 release runner driver'
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    const code = error?.code ?? 'WINDOWS_HELPER_BUILD_FAILED'
    process.stderr.write(`${JSON.stringify({ schemaVersion: 1, status: 'failed', code })}\n`)
    process.exitCode = 1
  })
}
