import path from 'node:path'

const INPUT_KEYS = Object.freeze(['repoId'])
const REPOSITORY_KEYS = Object.freeze([
  'repoId',
  'displayName',
  'remoteFingerprint',
  'root'
])
const COMPANY_RESULT_KEYS = Object.freeze(['companyId'])
const PROJECT_RESULT_KEYS = Object.freeze(['projectId'])
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/

export const GIT_WORKTREE_WORKSPACE_PROFILE = Object.freeze({
  strategy: 'git_worktree',
  autoArchive: false,
  autoCommit: false,
  autoDeleteBranch: false,
  autoDeleteWorktree: false,
  autoMerge: false,
  autoPush: false,
  autoReconcile: false,
  autoRepair: false
})

export class BootstrapRepositoryError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'BootstrapRepositoryError'
    this.code = code
  }
}

function fail(code, message) {
  throw new BootstrapRepositoryError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertExactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be a closed object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function assertIdentifier(value, label, code = 'BOOTSTRAP_RESPONSE_INVALID') {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail(code, `${label} is invalid`)
  }
  return value
}

function validateInput(value) {
  assertExactKeys(value, INPUT_KEYS, 'BOOTSTRAP_INPUT_INVALID', 'Bootstrap input')
  return Object.freeze({
    repoId: assertIdentifier(value.repoId, 'repoId', 'BOOTSTRAP_INPUT_INVALID')
  })
}

function validateDependencies(value) {
  if (!isPlainObject(value)) fail('BOOTSTRAP_DEPENDENCIES_INVALID', 'Dependencies are invalid')
  const { bindingStore, paperclipAdmin, repositoryLookup } = value
  if (
    !bindingStore ||
    typeof bindingStore.getBinding !== 'function' ||
    typeof bindingStore.bindingsForFingerprint !== 'function' ||
    typeof bindingStore.ensureDefaultCompany !== 'function' ||
    typeof bindingStore.bindProject !== 'function' ||
    !paperclipAdmin ||
    typeof paperclipAdmin.ensureDefaultCompany !== 'function' ||
    typeof paperclipAdmin.ensureProject !== 'function' ||
    !repositoryLookup ||
    typeof repositoryLookup.getById !== 'function'
  ) {
    fail('BOOTSTRAP_DEPENDENCIES_INVALID', 'Dependencies are invalid')
  }
  return { bindingStore, paperclipAdmin, repositoryLookup }
}

function validateRepository(value, expectedRepoId) {
  if (value === null) fail('BOOTSTRAP_REPOSITORY_NOT_FOUND', 'Repository was not found')
  assertExactKeys(value, REPOSITORY_KEYS, 'BOOTSTRAP_REPOSITORY_INVALID', 'Repository')
  const repoId = assertIdentifier(value.repoId, 'repository repoId')
  if (repoId !== expectedRepoId) {
    fail('BOOTSTRAP_REPOSITORY_INVALID', 'Repository identity does not match the lookup')
  }
  if (
    typeof value.displayName !== 'string' ||
    value.displayName.length === 0 ||
    value.displayName.length > 512 ||
    value.displayName.includes('\0')
  ) {
    fail('BOOTSTRAP_REPOSITORY_INVALID', 'Repository displayName is invalid')
  }
  if (
    typeof value.remoteFingerprint !== 'string' ||
    !FINGERPRINT_PATTERN.test(value.remoteFingerprint)
  ) {
    fail('BOOTSTRAP_REPOSITORY_INVALID', 'Repository remote fingerprint is invalid')
  }
  if (
    typeof value.root !== 'string' ||
    value.root.length === 0 ||
    value.root.length > 4096 ||
    value.root.includes('\0') ||
    (!path.posix.isAbsolute(value.root) && !path.win32.isAbsolute(value.root))
  ) {
    fail('BOOTSTRAP_REPOSITORY_INVALID', 'Repository root is invalid')
  }
  return Object.freeze({
    repoId,
    displayName: value.displayName,
    remoteFingerprint: value.remoteFingerprint,
    root: value.root
  })
}

function validateAdminResult(value, keys, idKey, label) {
  assertExactKeys(value, keys, 'BOOTSTRAP_RESPONSE_INVALID', label)
  return assertIdentifier(value[idKey], idKey)
}

function freezeResult(value) {
  if (Array.isArray(value)) return Object.freeze(value.map((entry) => freezeResult(entry)))
  if (!isPlainObject(value)) return value
  const result = {}
  for (const [key, entry] of Object.entries(value)) result[key] = freezeResult(entry)
  return Object.freeze(result)
}

function confirmation(repoId, reason, candidateRepoIds) {
  const value = { status: 'needs_confirmation', repoId, reason }
  if (candidateRepoIds !== undefined) value.candidateRepoIds = candidateRepoIds
  return freezeResult(value)
}

function validateExistingBinding(value, repoId) {
  if (value === null) return null
  if (!isPlainObject(value) || value.repoId !== repoId) {
    fail('BOOTSTRAP_BINDING_INVALID', 'Stored repository binding is invalid')
  }
  return value
}

function validateCandidates(value, currentRepoId) {
  if (!Array.isArray(value)) {
    fail('BOOTSTRAP_BINDING_INVALID', 'Repository fingerprint candidates are invalid')
  }
  const repoIds = value.map((binding) => {
    if (!isPlainObject(binding)) {
      fail('BOOTSTRAP_BINDING_INVALID', 'Repository fingerprint candidate is invalid')
    }
    return assertIdentifier(binding.repoId, 'candidate repoId')
  })
  return [...new Set(repoIds.filter((repoId) => repoId !== currentRepoId))]
    .sort(compareCodePoints)
}

function confirmationFromBindingResult(repoId, result) {
  const reason = typeof result?.reason === 'string'
    ? result.reason
    : 'binding_conflict'
  const candidateRepoIds = Array.isArray(result?.candidateRepoIds)
    ? result.candidateRepoIds.map((candidate) => assertIdentifier(candidate, 'candidate repoId'))
    : undefined
  return confirmation(repoId, reason, candidateRepoIds)
}

export async function bootstrapRepository(input, dependencyInput) {
  const { repoId } = validateInput(input)
  const { bindingStore, paperclipAdmin, repositoryLookup } = validateDependencies(dependencyInput)
  const repository = validateRepository(await repositoryLookup.getById(repoId), repoId)
  const existing = validateExistingBinding(bindingStore.getBinding(repoId), repoId)

  if (existing && existing.remoteFingerprint !== repository.remoteFingerprint) {
    return confirmation(repoId, 'remote_fingerprint_mismatch')
  }

  if (!existing) {
    const candidates = validateCandidates(
      bindingStore.bindingsForFingerprint(repository.remoteFingerprint),
      repoId
    )
    if (candidates.length > 0) {
      return confirmation(repoId, 'remote_fingerprint_ambiguous', candidates)
    }
  }

  const companyId = validateAdminResult(
    await paperclipAdmin.ensureDefaultCompany({ externalKey: 'githave-default-company' }),
    COMPANY_RESULT_KEYS,
    'companyId',
    'Company response'
  )
  if (existing && existing.companyId !== companyId) {
    return confirmation(repoId, 'default_company_mismatch')
  }

  const projectId = validateAdminResult(
    await paperclipAdmin.ensureProject({
      companyId,
      externalRepoId: repoId,
      displayName: repository.displayName,
      expectedProjectId: existing?.projectId ?? null,
      workspaceProfile: GIT_WORKTREE_WORKSPACE_PROFILE
    }),
    PROJECT_RESULT_KEYS,
    'projectId',
    'Project response'
  )
  if (existing && existing.projectId !== projectId) {
    return confirmation(repoId, 'project_identity_mismatch')
  }

  const companyBinding = bindingStore.ensureDefaultCompany(companyId)
  if (companyBinding?.status === 'needs_confirmation') {
    return confirmation(repoId, 'default_company_mismatch')
  }

  const projectBinding = bindingStore.bindProject({
    repoId,
    companyId,
    projectId,
    remoteFingerprint: repository.remoteFingerprint,
    lastConfirmedRoot: repository.root
  })
  if (projectBinding?.status === 'needs_confirmation') {
    return confirmationFromBindingResult(repoId, projectBinding)
  }
  if (!['bound', 'existing', 'moved'].includes(projectBinding?.status)) {
    fail('BOOTSTRAP_BINDING_INVALID', 'Repository binding result is invalid')
  }

  return freezeResult({
    status: 'ready',
    repoId,
    companyId,
    projectId,
    bindingStatus: projectBinding.status,
    workspaceStrategy: 'git_worktree'
  })
}
