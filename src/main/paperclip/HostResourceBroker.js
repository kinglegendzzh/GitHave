import resourceContract from './hostResourceSchemas.js'

const { HOST_RESOURCE_METHODS, decodeHostResourceValue } = resourceContract

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const OWNER_KEYS = Object.freeze([
  'webContentsId',
  'frameRoutingId',
  'tabId',
  'instanceId',
  'generation'
])
const ENTITY_REQUIRED = Object.freeze(['companyId', 'projectId', 'issueId', 'workspaceId'])
const INTENT_KIND = Object.freeze({
  'terminal.pending': 'terminal',
  'file.readonly': 'file',
  'review.open': 'review'
})

export class HostResourceBrokerError extends Error {
  constructor(code) {
    super('Paperclip resource request was rejected')
    this.name = 'HostResourceBrokerError'
    this.code = code
  }
}

function fail(code) {
  throw new HostResourceBrokerError(code)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) return false
  const wanted = new Set(expected)
  return actual.length === wanted.size && actual.every((key) => wanted.has(key))
}

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function validateOwner(value, code = 'HOST_RESOURCE_OWNER_INVALID') {
  if (
    !exactKeys(value, OWNER_KEYS) ||
    !Number.isSafeInteger(value.webContentsId) ||
    value.webContentsId < 1 ||
    !Number.isSafeInteger(value.frameRoutingId) ||
    value.frameRoutingId < 0 ||
    !isId(value.tabId) ||
    !isId(value.instanceId) ||
    !Number.isSafeInteger(value.generation) ||
    value.generation < 1
  ) fail(code)
  return Object.freeze({ ...value })
}

function ownerEquals(left, right) {
  return OWNER_KEYS.every((key) => left[key] === right[key])
}

function validateEntityIds(value) {
  if (!isPlainObject(value)) fail('HOST_RESOURCE_INPUT_INVALID')
  const allowed = new Set([
    ...ENTITY_REQUIRED,
    'runId',
    'fileId',
    'snapshotRequestId'
  ])
  const keys = Reflect.ownKeys(value)
  if (
    keys.some((key) => typeof key !== 'string' || !allowed.has(key)) ||
    ENTITY_REQUIRED.some((key) => !Object.prototype.hasOwnProperty.call(value, key)) ||
    keys.some((key) => !isId(value[key]))
  ) fail('HOST_RESOURCE_INPUT_INVALID')
  return Object.freeze({ ...value })
}

function validateBinding(binding, entityIds, expectedRevision) {
  if (!isPlainObject(binding)) fail('HOST_RESOURCE_SESSION_INVALID')
  for (const [key, value] of Object.entries(entityIds)) {
    if (binding[key] !== value) fail('HOST_RESOURCE_SESSION_INVALID')
  }
  if (
    !Number.isSafeInteger(binding.workspaceRevision) ||
    binding.workspaceRevision < 0 ||
    (expectedRevision !== undefined && binding.workspaceRevision !== expectedRevision)
  ) fail('HOST_RESOURCE_SESSION_INVALID')
  return binding
}

function activationPayloadEquals(left, right) {
  return ENTITY_REQUIRED.every((key) => left?.[key] === right?.[key]) &&
    isPlainObject(left) &&
    Reflect.ownKeys(left).length === ENTITY_REQUIRED.length
}

function resourceDecode(key, phase, value) {
  const method = HOST_RESOURCE_METHODS[key]
  const schemaId = method[`${phase}SchemaId`]
  const maximumBytes = method[`max${phase[0].toUpperCase()}${phase.slice(1)}Bytes`]
  try {
    return decodeHostResourceValue(schemaId, value, maximumBytes)
  } catch {
    fail('HOST_RESOURCE_INPUT_INVALID')
  }
}

function freezePublic(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) freezePublic(child)
  return Object.freeze(value)
}

export class HostResourceBroker {
  #createId
  #now
  #resolveWorkspaceBinding
  #terminalProvider
  #fileProvider
  #reviewProvider
  #grants = new Map()
  #sessions = new Map()
  #consumedClickNonces = new Set()
  #consumedClickNonceQueue = []
  #closed = false

  constructor({
    createId,
    now,
    resolveWorkspaceBinding,
    terminalProvider,
    fileProvider,
    reviewProvider
  } = {}) {
    if (
      typeof createId !== 'function' ||
      typeof now !== 'function' ||
      typeof resolveWorkspaceBinding !== 'function' ||
      !terminalProvider ||
      !['open', 'write', 'resize', 'subscribe', 'close'].every(
        (key) => typeof terminalProvider[key] === 'function'
      ) ||
      !fileProvider ||
      !['list', 'read'].every((key) => typeof fileProvider[key] === 'function') ||
      !reviewProvider ||
      typeof reviewProvider.get !== 'function'
    ) fail('HOST_RESOURCE_INPUT_INVALID')
    this.#createId = createId
    this.#now = now
    this.#resolveWorkspaceBinding = resolveWorkspaceBinding
    this.#terminalProvider = terminalProvider
    this.#fileProvider = fileProvider
    this.#reviewProvider = reviewProvider
  }

  issueGrant(input) {
    this.#assertOpen()
    this.#purgeExpiredGrants()
    if (this.#grants.size >= 256) fail('HOST_RESOURCE_GRANT_INVALID')
    if (!exactKeys(input, [
      'intent',
      'owner',
      'entityIds',
      'workspaceBinding',
      'expiresAt',
      'activation'
    ])) fail('HOST_RESOURCE_INPUT_INVALID')
    const resourceKind = INTENT_KIND[input.intent]
    if (resourceKind === undefined) fail('HOST_RESOURCE_INPUT_INVALID')
    const trustedOwner = validateOwner(input.owner)
    const ids = validateEntityIds(input.entityIds)
    const binding = validateBinding(input.workspaceBinding, ids)
    const issuedAt = this.#now()
    if (
      !Number.isSafeInteger(input.expiresAt) ||
      input.expiresAt <= issuedAt ||
      input.expiresAt > issuedAt + 10_000
    ) fail('HOST_RESOURCE_INPUT_INVALID')
    let activation = null
    if (resourceKind === 'terminal') {
      if (
        !exactKeys(input.activation, ['activationControlId', 'challengeId']) ||
        !isId(input.activation.activationControlId) ||
        !isId(input.activation.challengeId)
      ) fail('HOST_RESOURCE_INPUT_INVALID')
      activation = { ...input.activation, consumed: false }
    } else if (input.activation !== null) {
      fail('HOST_RESOURCE_INPUT_INVALID')
    }
    const launchGrantId = this.#newId(this.#grants)
    this.#grants.set(launchGrantId, {
      launchGrantId,
      intent: input.intent,
      resourceKind,
      owner: trustedOwner,
      entityIds: ids,
      workspaceRevision: binding.workspaceRevision,
      expiresAt: input.expiresAt,
      activation
    })
    return launchGrantId
  }

  consumeTerminalActivation(input, ownerInput) {
    if (this.#closed) return false
    let owner
    try {
      owner = validateOwner(ownerInput)
    } catch {
      return false
    }
    if (!exactKeys(input, [
      'activationControlId',
      'challengeId',
      'clickNonce',
      'generation',
      'instanceId',
      'method',
      'requestPayload',
      'sessionId'
    ])) return false
    if (
      !isId(input.activationControlId) ||
      !isId(input.challengeId) ||
      !isId(input.clickNonce) ||
      !Number.isSafeInteger(input.generation) ||
      input.generation < 1 ||
      !isId(input.instanceId) ||
      input.method !== 'host.openTerminal' ||
      !isId(input.sessionId) ||
      this.#consumedClickNonces.has(input.clickNonce)
    ) return false
    const grant = this.#grants.get(input.sessionId)
    if (
      !grant ||
      grant.intent !== 'terminal.pending' ||
      grant.expiresAt < this.#now() ||
      !ownerEquals(grant.owner, owner) ||
      grant.activation?.consumed !== false ||
      grant.activation.activationControlId !== input.activationControlId ||
      grant.activation.challengeId !== input.challengeId ||
      grant.owner.generation !== input.generation ||
      grant.owner.instanceId !== input.instanceId ||
      !activationPayloadEquals(input.requestPayload, grant.entityIds)
    ) return false
    grant.activation.consumed = true
    grant.activation.challengeId = null
    this.#consumedClickNonces.add(input.clickNonce)
    this.#consumedClickNonceQueue.push(input.clickNonce)
    while (this.#consumedClickNonceQueue.length > 256) {
      this.#consumedClickNonces.delete(this.#consumedClickNonceQueue.shift())
    }
    return true
  }

  async redeemGrant(input, ownerInput) {
    this.#assertOpen()
    if (!exactKeys(input, ['launchGrantId', 'expectedIntent'])) {
      fail('HOST_RESOURCE_INPUT_INVALID')
    }
    const owner = validateOwner(ownerInput)
    if (!isId(input.launchGrantId) || INTENT_KIND[input.expectedIntent] === undefined) {
      fail('HOST_RESOURCE_GRANT_INVALID')
    }
    const grant = this.#grants.get(input.launchGrantId)
    if (
      !grant ||
      grant.intent !== input.expectedIntent ||
      grant.expiresAt < this.#now()
    ) fail('HOST_RESOURCE_GRANT_INVALID')
    if (!ownerEquals(grant.owner, owner)) fail('HOST_RESOURCE_OWNER_INVALID')
    if (grant.resourceKind === 'terminal' && grant.activation?.consumed !== true) {
      fail('HOST_RESOURCE_ACTIVATION_REQUIRED')
    }
    const binding = validateBinding(
      await this.#resolveWorkspaceBinding({ ...grant.entityIds }),
      grant.entityIds,
      grant.workspaceRevision
    )
    this.#grants.delete(grant.launchGrantId)
    if (this.#sessions.size >= 128) fail('HOST_RESOURCE_SESSION_INVALID')
    const resourceSessionId = this.#newId(this.#sessions)
    const session = {
      resourceSessionId,
      resourceKind: grant.resourceKind,
      intent: grant.intent,
      owner: grant.owner,
      entityIds: grant.entityIds,
      workspaceRevision: grant.workspaceRevision,
      expiresAt: this.#now() + 30 * 60 * 1000,
      terminalHandle: null,
      terminalDispose: null,
      terminalEventSequence: 0,
      fileEntries: new Map(),
      closed: false
    }
    if (session.resourceKind === 'terminal') {
      try {
        session.terminalHandle = await this.#terminalProvider.open(binding)
      } catch {
        fail('HOST_RESOURCE_SESSION_INVALID')
      }
    }
    this.#sessions.set(resourceSessionId, session)
    return freezePublic({ resourceSessionId, resourceKind: session.resourceKind })
  }

  async onTerminalEvent(input, ownerInput, listener) {
    const request = resourceDecode('onTerminalEvent', 'request', input)
    if (typeof listener !== 'function') fail('HOST_RESOURCE_INPUT_INVALID')
    const { session } = await this.#session(request.resourceSessionId, ownerInput, 'terminal')
    if (session.terminalDispose !== null) fail('HOST_RESOURCE_SESSION_INVALID')
    let active = true
    const providerDispose = this.#terminalProvider.subscribe(
      session.terminalHandle,
      (providerEvent) => {
        if (!active || !isPlainObject(providerEvent)) return
        session.terminalEventSequence += 1
        const event = providerEvent.type === 'data'
          ? {
              resourceSessionId: session.resourceSessionId,
              eventSequence: session.terminalEventSequence,
              type: 'data',
              data: providerEvent.data
            }
          : {
              resourceSessionId: session.resourceSessionId,
              eventSequence: session.terminalEventSequence,
              type: 'exit',
              exitCode: providerEvent.exitCode,
              signal: providerEvent.signal
            }
        let decoded
        try {
          decoded = resourceDecode('onTerminalEvent', 'event', event)
        } catch {
          void this.#closeSessionInternal(session)
          return
        }
        listener(decoded)
      }
    )
    if (typeof providerDispose !== 'function') fail('HOST_RESOURCE_SESSION_INVALID')
    const dispose = () => {
      if (!active) return
      active = false
      if (session.terminalDispose === dispose) session.terminalDispose = null
      providerDispose()
    }
    session.terminalDispose = dispose
    return Object.freeze(dispose)
  }

  async writeTerminal(input, ownerInput) {
    const request = resourceDecode('writeTerminal', 'request', input)
    const { binding, session } = await this.#session(
      request.resourceSessionId,
      ownerInput,
      'terminal'
    )
    void binding
    let acceptedBytes
    try {
      acceptedBytes = await this.#terminalProvider.write(session.terminalHandle, request.data)
    } catch {
      fail('HOST_RESOURCE_SESSION_INVALID')
    }
    return resourceDecode('writeTerminal', 'result', { acceptedBytes })
  }

  async resizeTerminal(input, ownerInput) {
    const request = resourceDecode('resizeTerminal', 'request', input)
    const { session } = await this.#session(request.resourceSessionId, ownerInput, 'terminal')
    let applied
    try {
      applied = await this.#terminalProvider.resize(
        session.terminalHandle,
        request.cols,
        request.rows
      )
    } catch {
      fail('HOST_RESOURCE_SESSION_INVALID')
    }
    return resourceDecode('resizeTerminal', 'result', { applied })
  }

  async listFiles(input, ownerInput) {
    const request = resourceDecode('listFiles', 'request', input)
    const { binding, session } = await this.#session(request.resourceSessionId, ownerInput, 'file')
    let parentAuthority = binding.fileAuthority
    if (request.fileEntryId !== undefined) {
      const entry = session.fileEntries.get(request.fileEntryId)
      if (!entry) fail('HOST_RESOURCE_FILE_INVALID')
      parentAuthority = entry.authority
    }
    let result
    try {
      result = await this.#fileProvider.list(
        binding,
        parentAuthority,
        request.cursor ?? null,
        request.limit ?? null
      )
    } catch {
      fail('HOST_RESOURCE_FILE_INVALID')
    }
    if (!isPlainObject(result) || !Array.isArray(result.entries)) {
      fail('HOST_RESOURCE_FILE_INVALID')
    }
    const entries = result.entries.map((entry) => {
      if (
        !isPlainObject(entry) ||
        !isPlainObject(entry.authority) ||
        typeof entry.displayName !== 'string' ||
        entry.displayName.length === 0 ||
        entry.displayName.length > 512 ||
        /[\\/\0]/.test(entry.displayName) ||
        (
          entry.displayRelativeName !== null &&
          entry.displayRelativeName !== undefined &&
          (
            typeof entry.displayRelativeName !== 'string' ||
            entry.displayRelativeName.length === 0 ||
            entry.displayRelativeName.length > 2048 ||
            entry.displayRelativeName.includes('\0') ||
            entry.displayRelativeName.startsWith('/') ||
            entry.displayRelativeName.startsWith('\\') ||
            /^[A-Za-z]:/.test(entry.displayRelativeName) ||
            entry.displayRelativeName.split(/[\\/]/).includes('..')
          )
        ) ||
        !['file', 'directory'].includes(entry.kind)
      ) fail('HOST_RESOURCE_FILE_INVALID')
      if (session.fileEntries.size >= 10_000) fail('HOST_RESOURCE_FILE_INVALID')
      const fileEntryId = this.#newId(session.fileEntries)
      session.fileEntries.set(fileEntryId, { authority: entry.authority })
      return {
        fileEntryId,
        displayName: entry.displayName,
        displayRelativeName: entry.displayRelativeName ?? null,
        kind: entry.kind,
        mimeType: entry.mimeType ?? null,
        size: entry.size ?? null
      }
    })
    return resourceDecode('listFiles', 'result', {
      entries,
      nextCursor: result.nextCursor ?? null
    })
  }

  async readFileChunk(input, ownerInput) {
    const request = resourceDecode('readFileChunk', 'request', input)
    const { binding, session } = await this.#session(request.resourceSessionId, ownerInput, 'file')
    const fileEntry = session.fileEntries.get(request.fileEntryId)
    if (!fileEntry) fail('HOST_RESOURCE_FILE_INVALID')
    let result
    try {
      result = await this.#fileProvider.read(
        binding,
        fileEntry.authority,
        request.offset,
        request.limit
      )
    } catch {
      fail('HOST_RESOURCE_FILE_INVALID')
    }
    return resourceDecode('readFileChunk', 'result', {
      fileEntryId: request.fileEntryId,
      offset: request.offset,
      bytesBase64: result?.bytesBase64,
      eof: result?.eof,
      contentDigest: result?.contentDigest
    })
  }

  async getReviewDocument(input, ownerInput) {
    const request = resourceDecode('getReviewDocument', 'request', input)
    const { binding } = await this.#session(request.resourceSessionId, ownerInput, 'review')
    let document
    try {
      document = await this.#reviewProvider.get(binding)
    } catch {
      fail('HOST_RESOURCE_SESSION_INVALID')
    }
    return resourceDecode('getReviewDocument', 'result', document)
  }

  async closeSession(input, ownerInput) {
    const request = resourceDecode('closeSession', 'request', input)
    const owner = validateOwner(ownerInput)
    const session = this.#sessions.get(request.resourceSessionId)
    if (!session) return resourceDecode('closeSession', 'result', { closed: false })
    if (!ownerEquals(session.owner, owner)) fail('HOST_RESOURCE_OWNER_INVALID')
    await this.#closeSessionInternal(session)
    return resourceDecode('closeSession', 'result', { closed: true })
  }

  async destroyOwner(ownerInput) {
    const owner = validateOwner(ownerInput)
    for (const [grantId, grant] of this.#grants) {
      if (ownerEquals(grant.owner, owner)) this.#grants.delete(grantId)
    }
    const sessions = [...this.#sessions.values()].filter((session) =>
      ownerEquals(session.owner, owner)
    )
    await Promise.all(sessions.map((session) => this.#closeSessionInternal(session)))
  }

  async dispose() {
    if (this.#closed) return
    this.#closed = true
    this.#grants.clear()
    await Promise.all(
      [...this.#sessions.values()].map((session) => this.#closeSessionInternal(session))
    )
    this.#consumedClickNonces.clear()
    this.#consumedClickNonceQueue.length = 0
  }

  async #session(resourceSessionId, ownerInput, resourceKind) {
    this.#assertOpen()
    const owner = validateOwner(ownerInput)
    const session = this.#sessions.get(resourceSessionId)
    if (!session || session.closed || session.resourceKind !== resourceKind) {
      fail('HOST_RESOURCE_SESSION_INVALID')
    }
    if (session.expiresAt < this.#now()) {
      await this.#closeSessionInternal(session)
      fail('HOST_RESOURCE_SESSION_INVALID')
    }
    if (!ownerEquals(session.owner, owner)) fail('HOST_RESOURCE_OWNER_INVALID')
    let binding
    try {
      binding = validateBinding(
        await this.#resolveWorkspaceBinding({ ...session.entityIds }),
        session.entityIds,
        session.workspaceRevision
      )
    } catch {
      await this.#closeSessionInternal(session)
      fail('HOST_RESOURCE_SESSION_INVALID')
    }
    return { binding, session }
  }

  async #closeSessionInternal(session) {
    if (session.closed) return
    session.closed = true
    this.#sessions.delete(session.resourceSessionId)
    session.fileEntries.clear()
    if (session.terminalDispose !== null) {
      const dispose = session.terminalDispose
      session.terminalDispose = null
      dispose()
    }
    if (session.terminalHandle !== null) {
      try {
        await this.#terminalProvider.close(session.terminalHandle)
      } catch {
        // Authority is already revoked; provider cleanup is best effort.
      }
      session.terminalHandle = null
    }
  }

  #newId(registry) {
    const value = this.#createId()
    if (!isId(value) || registry.has(value)) fail('HOST_RESOURCE_INPUT_INVALID')
    return value
  }

  #purgeExpiredGrants() {
    const currentTime = this.#now()
    for (const [grantId, grant] of this.#grants) {
      if (grant.expiresAt < currentTime) this.#grants.delete(grantId)
    }
  }

  #assertOpen() {
    if (this.#closed) fail('HOST_RESOURCE_SESSION_INVALID')
  }
}
