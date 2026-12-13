import fs from 'node:fs'
import path from 'node:path'

const CONTROL_FLAG = '--githave-packaged-host-e2e-control-fd='
const CONTROL_FD = 3
const MAX_CONTROL_BYTES = 8192
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const CONTROL_KEYS = Object.freeze(['nonce', 'operation', 'repositoryRoot', 'schemaVersion'])
const SEEDER_KEYS = Object.freeze([
  'control',
  'managerDriver',
  'now',
  'receiptPath',
  'repositoryLookup'
])
const BOOTSTRAP_KEYS = Object.freeze([
  'bindingStatus',
  'companyId',
  'projectId',
  'repoId',
  'status',
  'workspaceStrategy'
])

export class PackagedHostE2EControlError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PackagedHostE2EControlError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PackagedHostE2EControlError(code, message)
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

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} is not closed`)
  }
}

function requireId(value, code, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) fail(code, `${label} is invalid`)
  return value
}

function requireAbsolutePath(value, code, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 4096 ||
    value.includes('\0') ||
    !path.isAbsolute(value)
  ) {
    fail(code, `${label} is invalid`)
  }
  return value
}

function defaultReadControl(fd, maximumBytes) {
  const buffer = Buffer.alloc(maximumBytes + 1)
  let offset = 0
  try {
    while (offset < buffer.length) {
      const count = fs.readSync(fd, buffer, offset, buffer.length - offset, null)
      if (count === 0) break
      offset += count
    }
  } finally {
    fs.closeSync(fd)
  }
  return buffer.subarray(0, offset)
}

function validateControl(value) {
  exactKeys(value, CONTROL_KEYS, 'PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E control')
  if (value.schemaVersion !== 1 || value.operation !== 'seed-packaged-host') {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E control version or operation is invalid')
  }
  return Object.freeze({
    nonce: requireId(value.nonce, 'PACKAGED_E2E_CONTROL_INVALID', 'Control nonce'),
    operation: value.operation,
    repositoryRoot: requireAbsolutePath(
      value.repositoryRoot,
      'PACKAGED_E2E_CONTROL_INVALID',
      'Control repository root'
    ),
    schemaVersion: value.schemaVersion
  })
}

export function readPackagedHostE2EControl(argv, reader = defaultReadControl) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Process arguments are invalid')
  }
  const controls = argv.filter((argument) => argument.startsWith(CONTROL_FLAG))
  if (controls.length === 0) return null
  if (controls.length !== 1 || controls[0] !== `${CONTROL_FLAG}${CONTROL_FD}`) {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E control descriptor is invalid')
  }
  if (typeof reader !== 'function') {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E control reader is invalid')
  }
  const bytes = reader(CONTROL_FD, MAX_CONTROL_BYTES)
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > MAX_CONTROL_BYTES) {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E control bytes are invalid')
  }
  let control
  try {
    control = JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E control JSON is invalid')
  }
  return validateControl(control)
}

function sidecarRequest(managerDriver, now, method, requestPath, body = null) {
  const handle = managerDriver.requestSidecar({
    body,
    deadlineMs: now() + 120_000,
    method,
    path: requestPath,
    signal: null
  })
  if (
    !isPlainObject(handle) ||
    typeof handle.cancel !== 'function' ||
    !handle.response ||
    typeof handle.response.then !== 'function'
  ) {
    fail('PACKAGED_E2E_SIDECAR_INVALID', 'Packaged E2E Sidecar handle is invalid')
  }
  return handle.response
}

function validateBootstrap(value) {
  exactKeys(value, BOOTSTRAP_KEYS, 'PACKAGED_E2E_BOOTSTRAP_INVALID', 'Bootstrap result')
  if (value.status !== 'ready' || value.workspaceStrategy !== 'git_worktree') {
    fail('PACKAGED_E2E_BOOTSTRAP_INVALID', 'Bootstrap result is not ready')
  }
  return Object.freeze({
    companyId: requireId(value.companyId, 'PACKAGED_E2E_BOOTSTRAP_INVALID', 'Company ID'),
    projectId: requireId(value.projectId, 'PACKAGED_E2E_BOOTSTRAP_INVALID', 'Project ID'),
    repoId: requireId(value.repoId, 'PACKAGED_E2E_BOOTSTRAP_INVALID', 'Repository ID')
  })
}

function selectWorkspace(projects, projectId, repositoryRoot) {
  if (!Array.isArray(projects)) {
    fail('PACKAGED_E2E_PROJECT_INVALID', 'Paperclip project list is invalid')
  }
  const project = projects.find((candidate) => candidate?.id === projectId)
  const matches = Array.isArray(project?.workspaces)
    ? project.workspaces.filter((workspace) => {
        if (
          workspace?.isPrimary !== true ||
          workspace.sourceType !== 'local_path' ||
          typeof workspace.cwd !== 'string' ||
          typeof workspace.id !== 'string' ||
          !ID_PATTERN.test(workspace.id)
        ) {
          return false
        }
        try {
          return fs.realpathSync(workspace.cwd) === repositoryRoot
        } catch {
          return false
        }
      })
    : []
  if (matches.length !== 1) {
    fail('PACKAGED_E2E_PROJECT_INVALID', 'Paperclip primary workspace is unavailable')
  }
  return matches[0].id
}

function writeReceipt(receiptPath, nonce, receipt) {
  const parent = path.dirname(receiptPath)
  fs.mkdirSync(parent, { mode: 0o700, recursive: true })
  const parentStat = fs.lstatSync(parent)
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {
    fail('PACKAGED_E2E_RECEIPT_INVALID', 'Packaged E2E receipt parent is invalid')
  }
  if (fs.existsSync(receiptPath)) {
    fail('PACKAGED_E2E_RECEIPT_INVALID', 'Packaged E2E receipt already exists')
  }
  const temporaryPath = `${receiptPath}.${nonce}.tmp`
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(receipt)}\n`, { flag: 'wx', mode: 0o600 })
    fs.linkSync(temporaryPath, receiptPath)
  } catch {
    fail('PACKAGED_E2E_RECEIPT_INVALID', 'Packaged E2E receipt could not be committed')
  } finally {
    fs.rmSync(temporaryPath, { force: true })
  }
}

export function createPackagedHostE2ESeeder(input) {
  exactKeys(input, SEEDER_KEYS, 'PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E seeder input')
  const { control, managerDriver, now, repositoryLookup } = input
  const receiptPath = requireAbsolutePath(
    input.receiptPath,
    'PACKAGED_E2E_CONTROL_INVALID',
    'Packaged E2E receipt path'
  )
  if (
    control !== null &&
    (!managerDriver ||
      typeof managerDriver.requestSidecar !== 'function' ||
      !repositoryLookup ||
      typeof repositoryLookup.getById !== 'function' ||
      typeof now !== 'function')
  ) {
    fail('PACKAGED_E2E_CONTROL_INVALID', 'Packaged E2E seeder dependencies are invalid')
  }
  const validatedControl = control === null ? null : validateControl(control)
  let state = validatedControl === null ? 'disabled' : 'armed'

  return Object.freeze({
    async seed(bootstrapInput) {
      if (state === 'disabled') return null
      if (state !== 'armed') fail('PACKAGED_E2E_CONSUMED', 'Packaged E2E control was consumed')
      state = 'consumed'
      const bootstrap = validateBootstrap(bootstrapInput)
      const repository = await repositoryLookup.getById(bootstrap.repoId)
      let expectedRoot
      let actualRoot
      try {
        expectedRoot = fs.realpathSync(validatedControl.repositoryRoot)
        actualRoot = fs.realpathSync(repository?.root)
      } catch {
        fail('PACKAGED_E2E_REPOSITORY_MISMATCH', 'Packaged E2E repository is unavailable')
      }
      if (expectedRoot !== actualRoot) {
        fail('PACKAGED_E2E_REPOSITORY_MISMATCH', 'Packaged E2E repository binding drifted')
      }
      const projects = await sidecarRequest(
        managerDriver,
        now,
        'GET',
        `/companies/${encodeURIComponent(bootstrap.companyId)}/projects`
      )
      const workspaceId = selectWorkspace(projects, bootstrap.projectId, actualRoot)
      const issue = await sidecarRequest(
        managerDriver,
        now,
        'POST',
        `/companies/${encodeURIComponent(bootstrap.companyId)}/issues`,
        {
          allowDuplicate: false,
          description: 'Ephemeral installed-app proof; never assigned or executed.',
          idempotencyKey: 'githave-packaged-host-e2e-v1',
          projectId: bootstrap.projectId,
          projectWorkspaceId: workspaceId,
          status: 'backlog',
          title: 'GitHave Packaged Host E2E'
        }
      )
      if (
        !isPlainObject(issue) ||
        requireId(issue.id, 'PACKAGED_E2E_ISSUE_INVALID', 'Issue ID') !== issue.id ||
        issue.projectId !== bootstrap.projectId ||
        issue.projectWorkspaceId !== workspaceId
      ) {
        fail('PACKAGED_E2E_ISSUE_INVALID', 'Packaged E2E issue binding is invalid')
      }
      const receipt = Object.freeze({
        companyId: bootstrap.companyId,
        issueId: issue.id,
        projectId: bootstrap.projectId,
        workspaceId
      })
      writeReceipt(receiptPath, validatedControl.nonce, receipt)
      return receipt
    }
  })
}
