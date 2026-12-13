import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import AdmZip from 'adm-zip'
import * as tar from 'tar'

import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'

const require = createRequire(import.meta.url)
const npmPackageRoot = path.dirname(require.resolve('npm/package.json'))
const npmCliPath = path.join(npmPackageRoot, 'bin', 'npm-cli.js')

export class LockedToolRuntimeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LockedToolRuntimeError'
    this.code = code
  }
}

function fail(code, message) {
  throw new LockedToolRuntimeError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('TOOLCHAIN_EXTRACT_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('TOOLCHAIN_EXTRACT_INVALID', `${label} has unknown or missing fields`)
  }
}

function requireRealDirectory(directoryPath, label) {
  if (typeof directoryPath !== 'string' || !path.isAbsolute(directoryPath)) {
    fail('TOOLCHAIN_EXTRACT_INVALID', `${label} must be absolute`)
  }
  const stat = fs.lstatSync(directoryPath)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('TOOLCHAIN_EXTRACT_INVALID', `${label} must be a real directory`)
  }
  return fs.realpathSync(directoryPath)
}

function requireRegularFile(filePath, label) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    fail('TOOLCHAIN_EXTRACT_INVALID', `${label} must be absolute`)
  }
  const stat = fs.lstatSync(filePath)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    fail('TOOLCHAIN_EXTRACT_INVALID', `${label} must be a safe regular file`)
  }
  return fs.realpathSync(filePath)
}

function assertContained(root, target) {
  const relative = path.relative(root, target)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail('TOOLCHAIN_EXTRACT_INVALID', 'Tool extraction path escaped its authority root')
  }
}

function validateArchiveMember(value) {
  const candidate = value.endsWith('/') ? value.slice(0, -1) : value
  if (
    candidate.length === 0 ||
    candidate.includes('\\') ||
    path.posix.isAbsolute(candidate) ||
    path.posix.normalize(candidate) !== candidate ||
    candidate === '..' ||
    candidate.startsWith('../')
  ) {
    fail('TOOLCHAIN_ARCHIVE_UNSAFE', 'Locked tool archive contains an unsafe path')
  }
}

function inspectExtractedTree(root) {
  function visit(relativeDirectory = '') {
    const absoluteDirectory = relativeDirectory === '' ? root : path.join(root, relativeDirectory)
    for (const entry of fs.readdirSync(absoluteDirectory, { withFileTypes: true })) {
      const relativePath =
        relativeDirectory === '' ? entry.name : path.posix.join(relativeDirectory, entry.name)
      const absolutePath = path.join(root, relativePath)
      const stat = fs.lstatSync(absolutePath)
      if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) {
        fail('TOOLCHAIN_ARCHIVE_UNSAFE', 'Locked tool archive contains a non-regular entry')
      }
      if (stat.isDirectory()) visit(relativePath)
    }
  }
  visit()
}

function runExecFile(execFileImpl, command, args, options) {
  return new Promise((resolve, reject) => {
    execFileImpl(command, args, options, (error, stdout = '', stderr = '') => {
      if (error) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

function closedProcessOptions(overrides = {}) {
  return {
    encoding: 'utf8',
    env: {
      DISABLE_AUTOUPDATER: '1',
      HOME: '/var/empty',
      LANG: 'C',
      LC_ALL: 'C',
      NO_COLOR: '1',
      PATH: '/usr/bin:/bin'
    },
    maxBuffer: 16 * 1024 * 1024,
    shell: false,
    timeout: 60_000,
    windowsHide: true,
    ...overrides
  }
}

export function createLockedAssetExtractor({
  registry,
  noticeRoot,
  npmCacheRoot,
  platformId = 'darwin-arm64',
  channelId = 'stable',
  execFileImpl = execFile
} = {}) {
  if (
    registry === null ||
    typeof registry?.select !== 'function' ||
    typeof execFileImpl !== 'function'
  ) {
    fail('TOOLCHAIN_EXTRACT_INVALID', 'Locked extractor dependencies are incomplete')
  }
  const canonicalNoticeRoot = requireRealDirectory(noticeRoot, 'Notice root')
  let canonicalNpmCacheRoot = null
  if (npmCacheRoot !== undefined) {
    if (typeof npmCacheRoot !== 'string' || !path.isAbsolute(npmCacheRoot)) {
      fail('TOOLCHAIN_EXTRACT_INVALID', 'NPM cache root must be absolute')
    }
    fs.mkdirSync(npmCacheRoot, { recursive: true, mode: 0o700 })
    canonicalNpmCacheRoot = requireRealDirectory(npmCacheRoot, 'NPM cache root')
  }

  async function extract(input) {
    exactKeys(
      input,
      ['toolId', 'version', 'artifactPath', 'assetName', 'stagingPath'],
      'tool extraction input'
    )
    const selection = registry.select(input.toolId, platformId)
    const channel = selection.platform.channels[channelId]
    if (
      selection.platform.availability !== 'locked_assets' ||
      channel === undefined ||
      input.version !== channel.version ||
      input.assetName !== channel.assetName
    ) {
      fail('TOOLCHAIN_EXTRACT_INVALID', 'Tool extraction is not bound to a locked channel')
    }
    const artifactPath = requireRegularFile(input.artifactPath, 'Artifact')
    const stagingPath = requireRealDirectory(input.stagingPath, 'Staging root')

    if (channel.extraction === 'tar_gz') {
      let memberCount = 0
      await tar.t({
        file: artifactPath,
        gzip: true,
        onentry(entry) {
          memberCount += 1
          validateArchiveMember(entry.path)
          if (!['File', 'Directory'].includes(entry.type)) {
            fail('TOOLCHAIN_ARCHIVE_UNSAFE', 'Locked tool tar contains links or special entries')
          }
        }
      })
      if (memberCount === 0) fail('TOOLCHAIN_ARCHIVE_UNSAFE', 'Locked tool archive is empty')
      await tar.x({ file: artifactPath, cwd: stagingPath, gzip: true, preservePaths: false })
    } else if (channel.extraction === 'zip') {
      const archive = new AdmZip(artifactPath)
      const entries = archive.getEntries()
      if (entries.length === 0) fail('TOOLCHAIN_ARCHIVE_UNSAFE', 'Locked tool archive is empty')
      for (const entry of entries) validateArchiveMember(entry.entryName)
      archive.extractAllTo(stagingPath, false, false)
    } else if (channel.extraction === 'binary') {
      const destination = path.join(stagingPath, channel.entrypoint)
      assertContained(stagingPath, destination)
      fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 })
      fs.copyFileSync(artifactPath, destination, fs.constants.COPYFILE_EXCL)
      fs.chmodSync(destination, 0o700)
    } else if (channel.extraction === 'npm_lock') {
      if (canonicalNpmCacheRoot === null) {
        fail('TOOLCHAIN_EXTRACT_INVALID', 'NPM cache root is required for a frozen NPM closure')
      }
      const closureRoot = path.join(canonicalNoticeRoot, 'deepseek-harness')
      assertContained(canonicalNoticeRoot, closureRoot)
      const packageSource = requireRegularFile(
        path.join(closureRoot, 'package.json'),
        'NPM package manifest'
      )
      const lockSource = requireRegularFile(
        path.join(closureRoot, 'package-lock.json'),
        'NPM package lock'
      )
      fs.copyFileSync(
        packageSource,
        path.join(stagingPath, 'package.json'),
        fs.constants.COPYFILE_EXCL
      )
      fs.copyFileSync(
        lockSource,
        path.join(stagingPath, 'package-lock.json'),
        fs.constants.COPYFILE_EXCL
      )
      const separator = platformId.indexOf('-')
      const operatingSystem = platformId.slice(0, separator)
      const cpu = platformId.slice(separator + 1)
      try {
        await runExecFile(
          execFileImpl,
          process.execPath,
          [
            npmCliPath,
            'ci',
            '--ignore-scripts',
            '--no-audit',
            '--no-fund',
            '--omit=dev',
            '--registry=https://registry.npmjs.org',
            `--cache=${canonicalNpmCacheRoot}`,
            `--os=${operatingSystem}`,
            `--cpu=${cpu}`
          ],
          closedProcessOptions({
            cwd: stagingPath,
            env: {
              ELECTRON_RUN_AS_NODE: '1',
              HOME: stagingPath,
              LANG: 'C',
              LC_ALL: 'C',
              NO_COLOR: '1',
              PATH: path.dirname(process.execPath),
              USERPROFILE: stagingPath
            },
            maxBuffer: 16 * 1024 * 1024,
            timeout: 15 * 60_000
          })
        )
      } catch {
        fail('TOOLCHAIN_NPM_INSTALL_FAILED', 'Frozen NPM dependency closure could not be installed')
      }
      fs.rmSync(path.join(stagingPath, 'node_modules', '.bin'), {
        force: true,
        recursive: true
      })
    } else {
      fail('TOOLCHAIN_EXTRACT_INVALID', 'Unknown locked extraction profile')
    }

    const extractedEntrypoint = path.join(stagingPath, channel.entrypoint)
    assertContained(stagingPath, extractedEntrypoint)
    requireRegularFile(extractedEntrypoint, 'Extracted entrypoint')
    fs.chmodSync(extractedEntrypoint, 0o700)
    inspectExtractedTree(stagingPath)
    const noticeSource = path.join(canonicalNoticeRoot, channel.license.sourcePath)
    assertContained(canonicalNoticeRoot, noticeSource)
    requireRegularFile(noticeSource, 'License notice')
    const noticeDestination = path.join(stagingPath, channel.license.noticePath)
    assertContained(stagingPath, noticeDestination)
    fs.mkdirSync(path.dirname(noticeDestination), { recursive: true, mode: 0o700 })
    fs.copyFileSync(noticeSource, noticeDestination, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(noticeDestination, 0o600)
    inspectExtractedTree(stagingPath)
    return frozenClone({ state: 'extracted', toolId: input.toolId, version: input.version })
  }

  return Object.freeze({ extract })
}

export function createLockedProbeDriver({ execFileImpl = execFile, probeHome } = {}) {
  if (typeof execFileImpl !== 'function' || typeof probeHome !== 'string') {
    fail('TOOLCHAIN_PROBE_DRIVER_INVALID', 'Probe driver dependency is invalid')
  }
  const canonicalProbeHome = requireRealDirectory(probeHome, 'Probe home')
  async function run(input) {
    exactKeys(
      input,
      ['executablePath', 'argv', 'env', 'shell', 'timeoutMs', 'maxOutputBytes'],
      'tool probe input'
    )
    if (
      typeof input.executablePath !== 'string' ||
      !path.isAbsolute(input.executablePath) ||
      !Array.isArray(input.argv) ||
      input.argv.some((argument) => typeof argument !== 'string') ||
      !isPlainObject(input.env) ||
      Object.keys(input.env).length !== 0 ||
      input.shell !== false ||
      !Number.isSafeInteger(input.timeoutMs) ||
      !Number.isSafeInteger(input.maxOutputBytes)
    ) {
      fail('TOOLCHAIN_PROBE_DRIVER_INVALID', 'Probe request is not closed')
    }
    requireRegularFile(input.executablePath, 'Probe executable')
    try {
      const javascriptEntrypoint = input.executablePath.endsWith('.js')
      const result = await runExecFile(
        execFileImpl,
        javascriptEntrypoint ? process.execPath : input.executablePath,
        javascriptEntrypoint ? [input.executablePath, ...input.argv] : input.argv,
        closedProcessOptions({
          env: {
            DISABLE_AUTOUPDATER: '1',
            ...(javascriptEntrypoint ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
            HOME: canonicalProbeHome,
            LANG: 'C',
            LC_ALL: 'C',
            NO_COLOR: '1',
            PATH: '/usr/bin:/bin'
          },
          timeout: input.timeoutMs,
          maxBuffer: input.maxOutputBytes
        })
      )
      return frozenClone({
        exitCode: 0,
        signal: null,
        stdout: result.stdout,
        stderr: result.stderr
      })
    } catch (error) {
      return frozenClone({
        exitCode: Number.isInteger(error?.code) ? error.code : 1,
        signal: typeof error?.signal === 'string' ? error.signal : null,
        stdout: typeof error?.stdout === 'string' ? error.stdout : '',
        stderr: typeof error?.stderr === 'string' ? error.stderr : ''
      })
    }
  }
  return Object.freeze({ run })
}
