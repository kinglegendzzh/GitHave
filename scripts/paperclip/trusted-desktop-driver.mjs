import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { withVerifiedInstallerArtifact } from '../../src/main/paperclip/PaperclipInstallerGate.js'

const DRIVER_METHODS = Object.freeze([
  'assertClean',
  'cleanup',
  'closeTab',
  'closeWindow',
  'exerciseFile',
  'exerciseReview',
  'exerciseTerminal',
  'install',
  'launch'
])
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

export class TrustedDesktopDriverError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'TrustedDesktopDriverError'
    this.code = code
  }
}

function fail(code, message) {
  throw new TrustedDesktopDriverError(code, message)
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

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function requireId(value, code, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) fail(code, `${label} is invalid`)
  return value
}

function requireVerified(value, code, label) {
  if (!isPlainObject(value) || value.status !== 'Verified') fail(code, `${label} failed`)
  return value
}

function defaultAssertRegularFile(filePath) {
  const stat = fs.lstatSync(filePath)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    fail('PACKAGED_HOST_INSTALL_REJECTED', 'Packaged executable identity is invalid')
  }
}

function defaultCommandRunner(invocation) {
  const options = {
    encoding: 'utf8',
    env: invocation.env,
    maxBuffer: 16 * 1024 * 1024,
    shell: invocation.shell
  }
  if (Number.isSafeInteger(invocation.inputFd) && invocation.inputFd >= 0) {
    options.stdio = ['ignore', 'pipe', 'pipe', invocation.inputFd]
  }
  return spawnSync(invocation.executable, invocation.args, options)
}

function defaultMakeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-packaged-host-e2e-'))
  for (const directory of ['installed', 'tmp', 'user-data']) {
    fs.mkdirSync(path.join(root, directory), { mode: 0o700 })
  }
  return root
}

function defaultMakeMountRoot() {
  const root = fs.mkdtempSync('/private/tmp/githave-packaged-host-mount-')
  fs.mkdirSync(path.join(root, 'mount'), { mode: 0o700 })
  return root
}

function defaultSpawnApp(invocation) {
  const child = spawn(invocation.executable, invocation.args, {
    detached: false,
    env: invocation.env,
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
    shell: invocation.shell
  })
  if (child.stdio[3] === null) {
    fail('PACKAGED_HOST_LAUNCH_REJECTED', 'Packaged E2E control pipe is unavailable')
  }
  child.stdio[3].end(`${JSON.stringify(invocation.controlInput)}\n`)
  return child
}

function defaultKillProcess(pid) {
  try {
    process.kill(pid, 'SIGTERM')
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error
  }
}

function defaultRunWorker(input) {
  const workerPath = path.join(import.meta.dirname, 'trusted-desktop-driver-worker.mjs')
  const child = spawnSync(process.execPath, [workerPath], {
    cwd: input.repositoryRoot,
    encoding: 'utf8',
    env: {
      HOME: input.userDataRoot,
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      TMPDIR: input.tempRoot
    },
    input: JSON.stringify(input),
    maxBuffer: 16 * 1024 * 1024,
    shell: false,
    timeout: 360_000
  })
  if (child.error !== undefined || child.signal !== null || child.status !== 0) {
    let diagnostic = [child.stdout, child.stderr]
      .filter((value) => typeof value === 'string' && value.length > 0)
      .join('\n')
      .replaceAll(input.repositoryRoot, '<repository>')
      .replaceAll(input.tempRoot, '<temp>')
      .trim()
    if (diagnostic.length === 0) {
      diagnostic = `exit=${String(child.status)};signal=${String(child.signal ?? 'none')}`
    }
    fail(
      'PACKAGED_HOST_DRIVER_FAILED',
      `Trusted desktop worker ${input.action} failed: ${diagnostic.slice(-4096)}`
    )
  }
  try {
    return JSON.parse(child.stdout.trim())
  } catch {
    fail('PACKAGED_HOST_DRIVER_FAILED', 'Trusted desktop worker receipt is invalid')
  }
}

function defaultRemoveTree(root) {
  fs.rmSync(root, { force: true, recursive: true })
}

function readBoundedTail(filePath, maximumBytes = 2048) {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile() || stat.size === 0) return null
    const byteCount = Math.min(stat.size, maximumBytes)
    const descriptor = fs.openSync(filePath, 'r')
    try {
      const bytes = Buffer.alloc(byteCount)
      fs.readSync(descriptor, bytes, 0, byteCount, stat.size - byteCount)
      return bytes.toString('utf8')
    } finally {
      fs.closeSync(descriptor)
    }
  } catch {
    return null
  }
}

function redactDiagnostic(value, repositoryRoot, tempRoot) {
  return value
    .replaceAll(repositoryRoot, '<repository>')
    .replaceAll(tempRoot, '<temp>')
    .replaceAll(/[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/gu, '<jwt>')
}

function packagedAppFailureDiagnostic({ appPid, repositoryRoot, tempRoot }) {
  let alive = false
  try {
    process.kill(appPid, 0)
    alive = true
  } catch (error) {
    if (error?.code !== 'ESRCH') alive = 'unknown'
  }
  const activePort = fs.existsSync(path.join(tempRoot, 'user-data', 'DevToolsActivePort'))
  const logs = [
    path.join(tempRoot, 'logs', 'packaged-app.stderr.log'),
    path.join(tempRoot, 'logs', 'packaged-app.stdout.log'),
    path.join(tempRoot, 'user-data', 'logs', 'logs.log')
  ]
    .map((filePath) => readBoundedTail(filePath))
    .filter((value) => value !== null)
    .join('\n')
  const status = `appAlive=${String(alive)};devToolsActivePort=${String(activePort)}`
  return redactDiagnostic(logs.length === 0 ? `${status};appLogs=unavailable` : `${status}\n${logs}`, repositoryRoot, tempRoot)
}

function validateFactoryInput(input) {
  exactKeys(
    input,
    ['artifactDescriptor', 'repositoryRoot'],
    'PACKAGED_HOST_DRIVER_INVALID',
    'Trusted desktop driver input'
  )
  const descriptor = input.artifactDescriptor
  if (
    !isPlainObject(descriptor) ||
    descriptor.platform !== 'darwin' ||
    !['arm64', 'x64'].includes(descriptor.arch) ||
    !SHA256_PATTERN.test(descriptor.artifactDigest) ||
    !SHA256_PATTERN.test(descriptor.descriptorDigest) ||
    typeof descriptor.artifactPath !== 'string' ||
    !path.isAbsolute(descriptor.artifactPath) ||
    typeof input.repositoryRoot !== 'string' ||
    !path.isAbsolute(input.repositoryRoot)
  ) {
    fail('PACKAGED_HOST_DRIVER_INVALID', 'Trusted desktop target is invalid')
  }
  return input
}

function createDarwinDriver(input, dependencyInput, resolveArtifactSource) {
  const { artifactDescriptor, repositoryRoot } = validateFactoryInput(input)
  const localOnly =
    isPlainObject(artifactDescriptor.support) &&
    Object.keys(artifactDescriptor.support).length === 2 &&
    artifactDescriptor.support.state === 'LocalOnly' &&
    artifactDescriptor.support.reason === 'adhoc_local_distribution'
  const dependencies = {
    assertRegularFile: defaultAssertRegularFile,
    commandRunner: defaultCommandRunner,
    createNonce: () => crypto.randomUUID(),
    killProcess: defaultKillProcess,
    makeMountRoot: defaultMakeMountRoot,
    makeTempRoot: defaultMakeTempRoot,
    removeTree: defaultRemoveTree,
    runWorker: defaultRunWorker,
    spawnApp: defaultSpawnApp,
    ...dependencyInput
  }
  for (const method of [
    'assertRegularFile',
    'commandRunner',
    'createNonce',
    'killProcess',
    'makeMountRoot',
    'makeTempRoot',
    'removeTree',
    'runWorker',
    'spawnApp'
  ]) {
    if (typeof dependencies[method] !== 'function') {
      fail('PACKAGED_HOST_DRIVER_INVALID', `Trusted desktop dependency ${method} is invalid`)
    }
  }

  let state = 'idle'
  let appPid = null
  let mountRoot = null
  let tempRoot = null
  let sessionId = null
  let installationId = null

  function requireInstallation(inputValue) {
    if (
      state !== 'installed' ||
      !isPlainObject(inputValue) ||
      inputValue.descriptorDigest !== artifactDescriptor.descriptorDigest ||
      inputValue.installationId !== installationId
    ) {
      fail('PACKAGED_HOST_LAUNCH_REJECTED', 'Packaged installation binding drifted')
    }
  }

  function requireSession(inputValue, keys) {
    exactKeys(inputValue, keys, 'PACKAGED_HOST_DRIVER_INVALID', 'Desktop action')
    if (state !== 'launched' || inputValue.sessionId !== sessionId) {
      fail('PACKAGED_HOST_DRIVER_INVALID', 'Packaged desktop session drifted')
    }
  }

  function worker(action, extras = {}) {
    try {
      return requireVerified(
        dependencies.runWorker({
          action,
          appPid,
          repositoryRoot,
          sessionId,
          tempRoot,
          userDataRoot: path.join(tempRoot, 'user-data'),
          ...extras
        }),
        'PACKAGED_HOST_DRIVER_FAILED',
        `Desktop ${action}`
      )
    } catch (error) {
      const cause = redactDiagnostic(
        error instanceof Error ? error.message : String(error),
        repositoryRoot,
        tempRoot
      )
      const diagnostic = packagedAppFailureDiagnostic({ appPid, repositoryRoot, tempRoot })
      fail(
        'PACKAGED_HOST_DRIVER_FAILED',
        `Desktop ${action} failed: ${cause}; ${diagnostic}`.slice(-8192)
      )
    }
  }

  function detachOwnedMount() {
    if (mountRoot === null || tempRoot === null) {
      fail('PACKAGED_HOST_CLEANUP_REJECTED', 'Packaged mount ownership is absent')
    }
    const mountPoint = path.join(mountRoot, 'mount')
    let detached = false
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const detach = dependencies.commandRunner({
        args: ['detach', mountPoint],
        env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        executable: '/usr/bin/hdiutil',
        operation: 'detach-dmg',
        shell: false
      })
      if (detach?.status === 0 && detach.signal === null) {
        detached = true
        break
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
    }
    if (!detached && localOnly) {
      const forcedDetach = dependencies.commandRunner({
        args: ['detach', '-force', mountPoint],
        env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        executable: '/usr/bin/hdiutil',
        operation: 'detach-local-dmg-force',
        shell: false
      })
      detached = forcedDetach?.status === 0 && forcedDetach.signal === null
    }
    if (!detached) {
      fail('PACKAGED_HOST_CLEANUP_REJECTED', 'Packaged DMG detach failed')
    }
    dependencies.removeTree(mountRoot)
    dependencies.removeTree(tempRoot)
    mountRoot = null
    tempRoot = null
  }

  const driver = {
    assertClean(actionInput) {
      requireSession(actionInput, ['installationId', 'sessionId'])
      if (actionInput.installationId !== installationId) {
        fail('PACKAGED_HOST_CLEANUP_REJECTED', 'Installation identity drifted')
      }
      return worker('assert-clean')
    },
    cleanup(actionInput) {
      exactKeys(
        actionInput,
        ['installationId', 'sessionId'],
        'PACKAGED_HOST_CLEANUP_REJECTED',
        'Desktop cleanup'
      )
      if (actionInput.installationId !== installationId || tempRoot === null) {
        fail('PACKAGED_HOST_CLEANUP_REJECTED', 'Desktop cleanup binding drifted')
      }
      if (appPid !== null) dependencies.killProcess(appPid)
      detachOwnedMount()
      appPid = null
      sessionId = null
      state = 'cleaned'
      return { status: 'Verified' }
    },
    closeTab(actionInput) {
      requireSession(actionInput, ['sessionId'])
      return worker('close-tab')
    },
    closeWindow(actionInput) {
      requireSession(actionInput, ['sessionId'])
      return worker('close-window')
    },
    exerciseFile(actionInput) {
      requireSession(actionInput, ['companyId', 'fileId', 'sessionId'])
      requireId(actionInput.companyId, 'PACKAGED_HOST_FILE_REJECTED', 'Company ID')
      requireId(actionInput.fileId, 'PACKAGED_HOST_FILE_REJECTED', 'File ID')
      return worker('file', {
        companyId: actionInput.companyId,
        fileId: actionInput.fileId
      })
    },
    exerciseReview(actionInput) {
      requireSession(actionInput, ['reviewId', 'sessionId'])
      requireId(actionInput.reviewId, 'PACKAGED_HOST_REVIEW_REJECTED', 'Review ID')
      return worker('review', { reviewId: actionInput.reviewId })
    },
    exerciseTerminal(actionInput) {
      requireSession(actionInput, ['activationKey', 'controlId', 'sessionId'])
      if (
        !['Enter', 'Space'].includes(actionInput.activationKey) ||
        actionInput.controlId !== 'paperclip-terminal-open'
      ) {
        fail('PACKAGED_HOST_TERMINAL_REJECTED', 'Terminal activation is invalid')
      }
      return worker('terminal', {
        activationKey: actionInput.activationKey,
        controlId: actionInput.controlId
      })
    },
    install(actionInput) {
      exactKeys(
        actionInput,
        ['artifactDescriptor'],
        'PACKAGED_HOST_INSTALL_REJECTED',
        'Desktop install'
      )
      if (state !== 'idle' || actionInput.artifactDescriptor !== artifactDescriptor) {
        fail('PACKAGED_HOST_INSTALL_REJECTED', 'Packaged descriptor binding drifted')
      }
      const artifactSource = resolveArtifactSource()
      tempRoot = dependencies.makeTempRoot(artifactSource.tempAnchor)
      try {
        mountRoot = dependencies.makeMountRoot()
      } catch (error) {
        dependencies.removeTree(tempRoot)
        tempRoot = null
        throw error
      }
      const mountPoint = path.join(mountRoot, 'mount')
      const mounted = dependencies.commandRunner({
        args: [
          'attach',
          '-readonly',
          '-nobrowse',
          '-mountpoint',
          mountPoint,
          artifactSource.mountPath
        ],
        env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        executable: '/usr/bin/hdiutil',
        ...(artifactSource.inputFd === undefined ? {} : { inputFd: artifactSource.inputFd }),
        operation: 'mount-dmg',
        shell: false
      })
      if (mounted?.status !== 0 || mounted.signal !== null) {
        dependencies.removeTree(mountRoot)
        dependencies.removeTree(tempRoot)
        mountRoot = null
        tempRoot = null
        fail('PACKAGED_HOST_INSTALL_REJECTED', 'Packaged DMG mount failed')
      }
      try {
        const mountedApp = path.join(mountPoint, 'GitHave.app')
        const executable = path.join(mountedApp, 'Contents', 'MacOS', 'GitHave')
        dependencies.assertRegularFile(executable)
        const installedApp = path.join(tempRoot, 'installed', 'GitHave.app')
        const copied = dependencies.commandRunner({
          args: [mountedApp, installedApp],
          env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
          executable: '/usr/bin/ditto',
          operation: 'install-app-copy',
          shell: false
        })
        if (copied?.status !== 0 || copied.signal !== null) {
          fail('PACKAGED_HOST_INSTALL_REJECTED', 'Packaged application copy failed')
        }
        dependencies.assertRegularFile(path.join(installedApp, 'Contents', 'MacOS', 'GitHave'))
        const installedSignature = dependencies.commandRunner({
          args: ['--verify', '--deep', '--strict', installedApp],
          env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
          executable: '/usr/bin/codesign',
          operation: 'verify-app-signature',
          shell: false
        })
        if (installedSignature?.status !== 0 || installedSignature.signal !== null) {
          fail('PACKAGED_HOST_INSTALL_REJECTED', 'Installed application signature is invalid')
        }
      } catch (error) {
        detachOwnedMount()
        throw error
      }
      installationId = `darwin-${artifactDescriptor.descriptorDigest.slice(0, 32)}`
      state = 'installed'
      return { installationId, status: 'Verified' }
    },
    launch(actionInput) {
      requireInstallation(actionInput)
      const executable = path.join(
        tempRoot,
        'installed',
        'GitHave.app',
        'Contents',
        'MacOS',
        'GitHave'
      )
      const environment = {
        HOME: path.join(tempRoot, 'user-data'),
        LANG: 'C.UTF-8',
        LC_ALL: 'C.UTF-8',
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        TMPDIR: path.join(tempRoot, 'tmp')
      }
      const child = dependencies.spawnApp({
        args: [
          '--remote-debugging-port=0',
          '--githave-packaged-host-e2e-control-fd=3',
          `--user-data-dir=${path.join(tempRoot, 'user-data')}`
        ],
        controlInput: Object.freeze({
          nonce: requireId(
            dependencies.createNonce(),
            'PACKAGED_HOST_LAUNCH_REJECTED',
            'Packaged E2E nonce'
          ),
          operation: 'seed-packaged-host',
          repositoryRoot,
          schemaVersion: 1
        }),
        env: environment,
        executable,
        shell: false
      })
      if (!child || !Number.isSafeInteger(child.pid) || child.pid < 1) {
        fail('PACKAGED_HOST_LAUNCH_REJECTED', 'Packaged app process did not start')
      }
      appPid = child.pid
      const ready = worker('await-ready')
      sessionId = requireId(ready.sessionId, 'PACKAGED_HOST_LAUNCH_REJECTED', 'Desktop session ID')
      state = 'launched'
      return { sessionId, status: 'Verified' }
    }
  }
  if (
    Object.keys(driver)
      .sort()
      .some((key, index) => key !== DRIVER_METHODS[index])
  ) {
    fail('PACKAGED_HOST_DRIVER_INVALID', 'Trusted desktop driver surface is invalid')
  }
  return Object.freeze(driver)
}

export function createDarwinTrustedDesktopDriver(input, dependencyInput = {}) {
  return createDarwinDriver(input, dependencyInput, () => ({
    mountPath: input.artifactDescriptor.artifactPath,
    tempAnchor: input.artifactDescriptor.artifactPath
  }))
}

function resolveVerifiedArtifactSource(artifactDescriptor, verifiedArtifact) {
  try {
    return withVerifiedInstallerArtifact(verifiedArtifact, (record) => {
      if (
        record.platform !== artifactDescriptor.platform ||
        record.arch !== artifactDescriptor.arch ||
        record.artifactDigest !== artifactDescriptor.artifactDigest ||
        record.manifestDigest !== artifactDescriptor.runtimeManifestDigest ||
        canonicalJson(record.fileIdentity) !== canonicalJson(artifactDescriptor.fileIdentity)
      ) {
        fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Verified installer artifact binding drifted')
      }
      return Object.freeze({
        inputFd: record.fd,
        mountPath: record.path,
        tempAnchor: artifactDescriptor.descriptorPath
      })
    })
  } catch (error) {
    if (error?.code?.startsWith('PACKAGED_HOST_')) throw error
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Verified installer artifact is invalid')
  }
}

export function createTrustedDesktopDriverFromVerifiedArtifact(input, dependencyInput = {}) {
  exactKeys(
    input,
    ['artifactDescriptor', 'repositoryRoot', 'verifiedArtifact'],
    'PACKAGED_HOST_DRIVER_INVALID',
    'Verified trusted desktop driver input'
  )
  if (process.platform !== 'darwin') {
    fail('PACKAGED_HOST_RUNNER_UNAVAILABLE', 'Trusted desktop runner is unsupported')
  }
  const factoryInput = {
    artifactDescriptor: input.artifactDescriptor,
    repositoryRoot: input.repositoryRoot
  }
  resolveVerifiedArtifactSource(input.artifactDescriptor, input.verifiedArtifact)
  return createDarwinDriver(factoryInput, dependencyInput, () =>
    resolveVerifiedArtifactSource(input.artifactDescriptor, input.verifiedArtifact)
  )
}

export function createTrustedDesktopDriver(input) {
  if (process.platform !== 'darwin') {
    fail('PACKAGED_HOST_RUNNER_UNAVAILABLE', 'Trusted desktop runner is unsupported')
  }
  return createDarwinTrustedDesktopDriver(input)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stderr.write(
    `${JSON.stringify({ code: 'PACKAGED_HOST_DRIVER_LIBRARY_ONLY', status: 'Fail' })}\n`
  )
  process.exitCode = 1
}
