import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const OWNER_KEYS = Object.freeze([
  'frameRoutingId',
  'generation',
  'instanceId',
  'tabId',
  'webContentsId'
])

export class ProductionPaperclipServicesError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ProductionPaperclipServicesError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ProductionPaperclipServicesError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function stableRevision(value) {
  const milliseconds = Date.parse(value)
  return Number.isSafeInteger(milliseconds) && milliseconds >= 0 ? milliseconds : 0
}

function canonicalRepository(value, expectedId = null, options = {}) {
  if (!isPlainObject(value)) fail('PRODUCTION_REPOSITORY_INVALID', 'GitHave repository is invalid')
  const repoId = String(value.id)
  const root = value.local_path
  if (
    !isId(repoId) ||
    (expectedId !== null && repoId !== expectedId) ||
    typeof value.name !== 'string' ||
    value.name.length === 0 ||
    value.name.length > 512 ||
    typeof root !== 'string' ||
    !path.isAbsolute(root)
  ) {
    fail('PRODUCTION_REPOSITORY_INVALID', 'GitHave repository identity is invalid')
  }
  let canonicalRoot
  try {
    canonicalRoot = fs.realpathSync(root)
  } catch {
    if (options.allowUnavailableRoot === true) return null
    fail('PRODUCTION_REPOSITORY_INVALID', 'GitHave repository root is unavailable')
  }
  const remote =
    typeof value.repo_url === 'string' && value.repo_url.length > 0
      ? value.repo_url
      : `local-repository:${repoId}`
  return Object.freeze({
    repoId,
    displayName: value.name,
    remoteFingerprint: sha256(remote),
    root: canonicalRoot
  })
}

export function createProductionRepositoryLookup(gitHaveRequest) {
  async function list() {
    const repositories = await gitHaveRequest({ method: 'GET', path: '/repos/list' })
    if (!Array.isArray(repositories) || repositories.length === 0) {
      fail('PRODUCTION_REPOSITORY_UNAVAILABLE', 'GitHave has no active repository')
    }
    return repositories
  }
  return Object.freeze({
    async listAvailableRepoIds() {
      const repositories = await list()
      repositories.sort((left, right) => Number(right?.id) - Number(left?.id))
      const repoIds = []
      for (const repository of repositories) {
        try {
          const available = canonicalRepository(repository, null, { allowUnavailableRoot: true })
          if (available !== null) repoIds.push(available.repoId)
        } catch {
          // A stale or malformed GitHave record must not hide otherwise usable repositories.
        }
      }
      if (repoIds.length === 0) {
        fail('PRODUCTION_REPOSITORY_UNAVAILABLE', 'GitHave has no available repository')
      }
      return Object.freeze([...new Set(repoIds)])
    },
    async getActiveRepoId() {
      const repositories = await list()
      repositories.sort((left, right) => Number(right?.id) - Number(left?.id))
      for (const repository of repositories) {
        const available = canonicalRepository(repository, null, { allowUnavailableRoot: true })
        if (available !== null) return available.repoId
      }
      fail('PRODUCTION_REPOSITORY_UNAVAILABLE', 'GitHave has no available repository')
    },
    async getById(repoId) {
      if (!isId(repoId)) fail('PRODUCTION_REPOSITORY_INVALID', 'Repository ID is invalid')
      const repository = await gitHaveRequest({
        method: 'GET',
        path: `/repos/${encodeURIComponent(repoId)}`
      })
      return canonicalRepository(repository, repoId)
    }
  })
}

function sidecarRequest(managerDriver, method, requestPath, body = null) {
  const handle = managerDriver.requestSidecar({
    body,
    deadlineMs: Date.now() + 120_000,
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
    fail('PRODUCTION_SIDECAR_INVALID', 'Managed Sidecar request handle is invalid')
  }
  return handle.response
}

function createPaperclipAdmin(managerDriver, repositoryLookup, projectBindings) {
  const companyName = 'GitHave Workspace'

  async function ensureBuiltInAgentsEnabled() {
    const experimental = await sidecarRequest(
      managerDriver,
      'GET',
      '/instance/settings/experimental'
    )
    if (!isPlainObject(experimental)) {
      fail('PRODUCTION_SETTINGS_INVALID', 'Paperclip experimental settings are invalid')
    }
    if (experimental.enableBuiltInAgents === true) return
    const updated = await sidecarRequest(
      managerDriver,
      'PATCH',
      '/instance/settings/experimental',
      { enableBuiltInAgents: true }
    )
    if (!isPlainObject(updated) || updated.enableBuiltInAgents !== true) {
      fail('PRODUCTION_SETTINGS_INVALID', 'Paperclip built-in agents were not enabled')
    }
  }

  return Object.freeze({
    async ensureDefaultCompany({ externalKey } = {}) {
      if (externalKey !== 'githave-default-company') {
        fail('PRODUCTION_COMPANY_INVALID', 'Default company key is invalid')
      }
      await ensureBuiltInAgentsEnabled()
      const companies = await sidecarRequest(managerDriver, 'GET', '/companies')
      if (!Array.isArray(companies)) fail('PRODUCTION_COMPANY_INVALID', 'Company list is invalid')
      const matches = companies.filter((company) => company?.name === companyName)
      if (matches.length > 1) fail('PRODUCTION_COMPANY_AMBIGUOUS', 'Default company is ambiguous')
      const company =
        matches[0] ??
        (await sidecarRequest(managerDriver, 'POST', '/companies', {
          name: companyName,
          description: 'GitHave managed Paperclip workspace',
          budgetMonthlyCents: 0
        }))
      if (!isPlainObject(company) || !isId(company.id)) {
        fail('PRODUCTION_COMPANY_INVALID', 'Default company response is invalid')
      }
      return Object.freeze({ companyId: company.id })
    },
    async ensureProject(input = {}) {
      if (
        !isId(input.companyId) ||
        !isId(input.externalRepoId) ||
        typeof input.displayName !== 'string' ||
        input.displayName.length === 0 ||
        (input.expectedProjectId !== null && !isId(input.expectedProjectId)) ||
        input.workspaceProfile?.strategy !== 'git_worktree'
      ) {
        fail('PRODUCTION_PROJECT_INVALID', 'Project bootstrap input is invalid')
      }
      const repository = await repositoryLookup.getById(input.externalRepoId)
      const requestPath = `/companies/${encodeURIComponent(input.companyId)}/projects`
      const listed = await sidecarRequest(managerDriver, 'GET', requestPath)
      if (!Array.isArray(listed)) fail('PRODUCTION_PROJECT_INVALID', 'Project list is invalid')
      const deterministicName = `GitHave · ${input.displayName} [${input.externalRepoId}]`
      let project
      if (input.expectedProjectId !== null) {
        project = listed.find((candidate) => candidate?.id === input.expectedProjectId)
        if (!project) fail('PRODUCTION_PROJECT_MISSING', 'Bound Paperclip project is unavailable')
      } else {
        const matches = listed.filter((candidate) => candidate?.name === deterministicName)
        if (matches.length > 1)
          fail('PRODUCTION_PROJECT_AMBIGUOUS', 'Paperclip project is ambiguous')
        project =
          matches[0] ??
          (await sidecarRequest(managerDriver, 'POST', requestPath, {
            name: deterministicName,
            description: 'GitHave repository managed by Paperclip',
            status: 'backlog',
            executionWorkspacePolicy: {
              enabled: true,
              defaultMode: 'isolated_workspace',
              allowIssueOverride: false,
              workspaceStrategy: { type: 'git_worktree', baseRef: 'HEAD' }
            },
            workspace: {
              name: 'GitHave Primary',
              sourceType: 'local_path',
              cwd: repository.root,
              isPrimary: true
            }
          }))
      }
      if (!isPlainObject(project) || !isId(project.id)) {
        fail('PRODUCTION_PROJECT_INVALID', 'Paperclip project response is invalid')
      }
      projectBindings.set(
        project.id,
        Object.freeze({
          companyId: input.companyId,
          repoId: input.externalRepoId
        })
      )
      return Object.freeze({ projectId: project.id })
    }
  })
}

function createHostAuthority(managerDriver, repositoryLookup, projectBindings) {
  const owners = new Map()
  const worldOwners = new Map()

  function ownerKey(owner) {
    return JSON.stringify(OWNER_KEYS.map((key) => owner[key]))
  }

  function currentOwner(input) {
    const current = worldOwners.get(input.webContentsId)
    if (!current) fail('PRODUCTION_HOST_OWNER_INVALID', 'Paperclip Host owner is unavailable')
    const owner = Object.freeze({
      frameRoutingId: input.frameRoutingId,
      generation: current.generation,
      instanceId: current.instanceId,
      tabId: current.tabId,
      webContentsId: input.webContentsId
    })
    owners.set(ownerKey(owner), owner)
    return owner
  }

  return Object.freeze({
    async resolveWorkspaceBinding(ids) {
      if (
        !isPlainObject(ids) ||
        !isId(ids.companyId) ||
        !isId(ids.projectId) ||
        !isId(ids.issueId) ||
        !isId(ids.workspaceId)
      ) {
        fail('PRODUCTION_HOST_BINDING_INVALID', 'Host entity IDs are invalid')
      }
      const projectBinding = projectBindings.get(ids.projectId)
      if (!projectBinding || projectBinding.companyId !== ids.companyId) {
        fail('PRODUCTION_HOST_BINDING_INVALID', 'Host project binding is unavailable')
      }
      const repository = await repositoryLookup.getById(projectBinding.repoId)
      const encodedCompany = encodeURIComponent(ids.companyId)
      const [projects, issues] = await Promise.all([
        sidecarRequest(managerDriver, 'GET', `/companies/${encodedCompany}/projects`),
        sidecarRequest(managerDriver, 'GET', `/companies/${encodedCompany}/issues`)
      ])
      const project = Array.isArray(projects)
        ? projects.find((candidate) => candidate?.id === ids.projectId)
        : null
      const workspace = Array.isArray(project?.workspaces)
        ? project.workspaces.find((candidate) => candidate?.id === ids.workspaceId)
        : null
      const issue = Array.isArray(issues)
        ? issues.find((candidate) => candidate?.id === ids.issueId)
        : null
      if (
        !project ||
        !workspace ||
        workspace.sourceType !== 'local_path' ||
        workspace.cwd !== repository.root ||
        issue?.projectId !== ids.projectId ||
        issue?.projectWorkspaceId !== ids.workspaceId
      ) {
        fail('PRODUCTION_HOST_BINDING_INVALID', 'Host workspace re-query did not match')
      }
      const fileId = isId(ids.fileId) ? ids.fileId : 'workspace-root'
      const snapshotRequestId = isId(ids.snapshotRequestId)
        ? ids.snapshotRequestId
        : 'snapshot-workspace'
      return Object.freeze({
        ...ids,
        workspaceRevision: stableRevision(project.updatedAt),
        authorityPath: repository.root,
        terminalAuthority: Object.freeze({ cwd: repository.root, executable: '/bin/zsh' }),
        fileAuthority: Object.freeze({
          fileId,
          kind: 'directory',
          relative: '',
          root: repository.root
        }),
        snapshotAuthority: Object.freeze({
          snapshotRequestId,
          workspaceRoot: repository.root
        })
      })
    },
    async resolveTabId(input) {
      if (
        !isPlainObject(input) ||
        !Number.isSafeInteger(input.webContentsId) ||
        input.webContentsId < 1 ||
        !Number.isSafeInteger(input.generation) ||
        input.generation < 1 ||
        !isId(input.instanceId)
      ) {
        fail('PRODUCTION_HOST_OWNER_INVALID', 'Paperclip world owner is invalid')
      }
      const tabId = `paperclip-tab-${input.webContentsId}`
      worldOwners.set(
        input.webContentsId,
        Object.freeze({
          generation: input.generation,
          instanceId: input.instanceId,
          tabId
        })
      )
      return tabId
    },
    async resolveGrantOwner(input) {
      if (!isPlainObject(input) || !isId(input.launchGrantId)) {
        fail('PRODUCTION_HOST_OWNER_INVALID', 'Paperclip grant owner input is invalid')
      }
      return currentOwner(input)
    },
    async resolveResourceOwner(input) {
      if (!isPlainObject(input) || !isId(input.resourceSessionId)) {
        fail('PRODUCTION_HOST_OWNER_INVALID', 'Paperclip resource owner input is invalid')
      }
      return currentOwner(input)
    },
    async ackHostIntent(input) {
      if (
        !isPlainObject(input) ||
        !isId(input.eventId) ||
        !isId(input.instanceId) ||
        !Number.isSafeInteger(input.generation) ||
        input.resultCode !== 'handled' ||
        ![...worldOwners.values()].some(
          (owner) => owner.instanceId === input.instanceId && owner.generation === input.generation
        )
      ) {
        fail('PRODUCTION_HOST_OWNER_INVALID', 'Paperclip Host acknowledgement is invalid')
      }
      return Object.freeze({ acknowledged: true })
    },
    activeResourceOwners({ webContentsId } = {}) {
      return [...owners.values()].filter((owner) => owner.webContentsId === webContentsId)
    }
  })
}

function createTerminalAdapter(pty, platform) {
  if (platform !== 'darwin' || !pty || typeof pty.spawn !== 'function') {
    fail('PRODUCTION_TERMINAL_UNAVAILABLE', 'Trusted PTY adapter is unavailable')
  }
  const handles = new Map()
  let sequence = 0
  function record(handle) {
    const value = handles.get(handle)
    if (!value) fail('PRODUCTION_TERMINAL_INVALID', 'Terminal handle is invalid')
    return value
  }
  return Object.freeze({
    async open(binding) {
      if (
        !isPlainObject(binding?.terminalAuthority) ||
        binding.terminalAuthority.executable !== '/bin/zsh' ||
        binding.terminalAuthority.cwd !== binding.authorityPath
      ) {
        fail('PRODUCTION_TERMINAL_INVALID', 'Terminal authority is invalid')
      }
      const processHandle = pty.spawn('/bin/zsh', ['-l'], {
        cols: 80,
        rows: 24,
        cwd: binding.authorityPath,
        env: {
          HOME: binding.authorityPath,
          LANG: 'C.UTF-8',
          LC_ALL: 'C.UTF-8',
          PATH: '/usr/bin:/bin',
          TERM: 'xterm-256color',
          TMPDIR: '/tmp'
        },
        name: 'xterm-256color'
      })
      const handle = Object.freeze({ terminalId: `terminal-${++sequence}` })
      const listeners = new Set()
      const disposables = [
        processHandle.onData((data) => {
          for (const listener of listeners) listener({ type: 'data', data })
        }),
        processHandle.onExit(({ exitCode, signal }) => {
          for (const listener of listeners) listener({ type: 'exit', exitCode, signal })
        })
      ]
      handles.set(handle, { disposables, listeners, processHandle })
      return handle
    },
    async write(handle, data) {
      const active = record(handle)
      active.processHandle.write(data)
      return Buffer.byteLength(data, 'utf8')
    },
    async resize(handle, cols, rows) {
      record(handle).processHandle.resize(cols, rows)
      return true
    },
    subscribe(handle, listener) {
      const active = record(handle)
      active.listeners.add(listener)
      return () => active.listeners.delete(listener)
    },
    async close(handle) {
      const active = handles.get(handle)
      if (!active) return false
      handles.delete(handle)
      for (const disposable of active.disposables) disposable?.dispose?.()
      active.listeners.clear()
      active.processHandle.kill()
      return true
    },
    async dispose() {
      await Promise.all([...handles.keys()].map((handle) => this.close(handle)))
    }
  })
}

function createOpaqueFileResolver() {
  function authority(value, binding) {
    if (
      !isPlainObject(value) ||
      value.root !== binding.authorityPath ||
      typeof value.relative !== 'string' ||
      value.relative.includes('\0') ||
      path.isAbsolute(value.relative)
    ) {
      fail('PRODUCTION_FILE_AUTHORITY_INVALID', 'File authority is invalid')
    }
    const absolute = path.resolve(value.root, value.relative)
    const relative = path.relative(value.root, absolute)
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      fail('PRODUCTION_FILE_AUTHORITY_INVALID', 'File authority escaped its workspace')
    }
    return { absolute, relative }
  }
  return Object.freeze({
    async list(binding, parentAuthority, cursor, limit) {
      if (cursor !== null) fail('PRODUCTION_FILE_CURSOR_INVALID', 'File cursor is unsupported')
      const parent = authority(parentAuthority, binding)
      const maximum = limit === null ? 100 : Math.min(limit, 100)
      const entries = fs
        .readdirSync(parent.absolute, { withFileTypes: true })
        .filter((entry) => entry.name !== '.git' && !entry.isSymbolicLink())
        .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
        .slice(0, maximum)
        .map((entry) => {
          const relative = path.join(parent.relative, entry.name)
          const absolute = path.join(parent.absolute, entry.name)
          const stat = fs.lstatSync(absolute)
          if (!stat.isFile() && !stat.isDirectory()) return null
          return Object.freeze({
            authority: Object.freeze({
              fileId: parentAuthority.fileId,
              kind: stat.isDirectory() ? 'directory' : 'file',
              relative,
              root: binding.authorityPath
            }),
            displayName: entry.name,
            displayRelativeName: relative,
            kind: stat.isDirectory() ? 'directory' : 'file',
            mimeType: null,
            size: stat.isFile() ? stat.size : null
          })
        })
        .filter(Boolean)
      return Object.freeze({ entries, nextCursor: null })
    },
    async read(binding, fileAuthority, offset, limit) {
      const file = authority(fileAuthority, binding)
      const stat = fs.lstatSync(file.absolute)
      if (!stat.isFile() || stat.isSymbolicLink()) {
        fail('PRODUCTION_FILE_AUTHORITY_INVALID', 'File is not readable')
      }
      const bytes = Buffer.alloc(Math.min(limit, Math.max(0, stat.size - offset)))
      const descriptor = fs.openSync(file.absolute, 'r')
      let count
      try {
        count = fs.readSync(descriptor, bytes, 0, bytes.length, offset)
      } finally {
        fs.closeSync(descriptor)
      }
      const chunk = bytes.subarray(0, count)
      return Object.freeze({
        bytesBase64: chunk.toString('base64'),
        contentDigest: sha256(chunk),
        eof: offset + count >= stat.size
      })
    },
    async dispose() {}
  })
}

function createReviewDependencies(platform, arch, filesystem) {
  return Object.freeze({
    snapshotDriver: Object.freeze({
      async probeHelper(input) {
        return Object.freeze({
          available: false,
          helperId: input.helperId,
          helperVersion: input.helperVersion,
          identityVerified: false,
          privilege: 'not_required',
          primitive: input.primitive,
          volumeIdentity: 'unavailable',
          workspaceVolumeIdentity: 'unavailable'
        })
      },
      async invokeHelper() {
        fail('PRODUCTION_SNAPSHOT_UNAVAILABLE', 'Atomic snapshot helper is unavailable')
      }
    }),
    processController: Object.freeze({
      async terminateAndWait() {
        return Object.freeze({ confirmed: false })
      }
    }),
    gitExecutable: '/usr/bin/git',
    commandRunner(invocation) {
      return spawnSync(invocation.executable, invocation.argv, {
        cwd: invocation.cwd,
        encoding: invocation.encoding,
        env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
        maxBuffer: invocation.maxBuffer,
        shell: false
      })
    },
    trustedProducerCatalog: Object.freeze([]),
    reviewResolver: Object.freeze({
      async resolve(binding) {
        if (!isPlainObject(binding?.snapshotAuthority)) {
          fail('PRODUCTION_REVIEW_INVALID', 'Review binding is invalid')
        }
        return Object.freeze({
          evidence: Object.freeze([]),
          snapshotRequest: Object.freeze({
            arch,
            epoch: binding.workspaceRevision,
            filesystem,
            ownerId: binding.companyId,
            platform,
            timeoutMs: 5_000,
            watcherHealthy: true,
            workspaceId: binding.workspaceId,
            workspaceRoot: binding.snapshotAuthority.workspaceRoot
          }),
          verificationPolicy: Object.freeze({
            policyId: 'githave-live-review',
            policyVersion: 1,
            policyDigest: sha256('githave-live-review-v1'),
            requirements: Object.freeze([
              Object.freeze({
                requirementId: 'workspace-tests',
                commandId: 'workspace-tests',
                trustedProducerId: 'unavailable-snapshot-producer'
              })
            ])
          }),
          workspaceRevision: binding.workspaceRevision
        })
      },
      async dispose() {}
    })
  })
}

export function createProductionPaperclipServices(input = {}) {
  if (
    !isPlainObject(input) ||
    !['darwin', 'linux'].includes(input.platform) ||
    !['arm64', 'x64'].includes(input.arch) ||
    !isId(input.filesystem) ||
    typeof input.gitHaveRequest !== 'function' ||
    !input.managerDriver ||
    typeof input.managerDriver.requestSidecar !== 'function'
  ) {
    fail('PRODUCTION_SERVICES_INVALID', 'Production Paperclip services are incomplete')
  }
  const projectBindings = new Map()
  const repositoryLookup = createProductionRepositoryLookup(input.gitHaveRequest)
  const paperclipAdmin = createPaperclipAdmin(
    input.managerDriver,
    repositoryLookup,
    projectBindings
  )
  const hostAuthority = createHostAuthority(input.managerDriver, repositoryLookup, projectBindings)
  const hostResources = Object.freeze({
    terminalAdapter: createTerminalAdapter(input.pty, input.platform),
    opaqueFileResolver: createOpaqueFileResolver(),
    ...createReviewDependencies(input.platform, input.arch, input.filesystem)
  })
  return Object.freeze({ hostAuthority, hostResources, paperclipAdmin, repositoryLookup })
}
