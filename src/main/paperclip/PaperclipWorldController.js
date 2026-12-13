export const EMBEDDED_VIEWS = Object.freeze([
  'tasks',
  'agents',
  'skills',
  'approvals',
  'costs',
  'activity',
  'project',
  'settings'
])

const VIEW_SET = new Set(EMBEDDED_VIEWS)
const LOCALE_SET = new Set(['en', 'zh-CN'])
const THEME_SET = new Set(['dark', 'light', 'system'])
const ENTITY_KEYS = Object.freeze(['companyId', 'issueId', 'projectId', 'runId', 'skillId'])
const MOUNT_KEYS = Object.freeze([
  'initialLocation',
  'instanceId',
  'portalId',
  'revision',
  'rootId',
  'theme'
])

export class PaperclipWorldControllerError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipWorldControllerError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipWorldControllerError(code, message)
}

function recordControllerObservation(stage, error = null) {
  const candidate = typeof error?.code === 'string' ? error.code : ''
  const code = /^[A-Z][A-Z0-9_]{2,127}$/u.test(candidate) ? candidate : ''
  console.info(
    '[PaperclipWorldControllerDiagnostics]',
    JSON.stringify(Object.freeze({ code, stage }))
  )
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

function hasExactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) return false
  actual.sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

function isOpaqueId(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
  )
}

function isRevision(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function normalizeEntityIds(value) {
  if (!isPlainObject(value)) fail('INVALID_LIFECYCLE', 'Entity IDs are invalid')
  const keys = Object.keys(value)
  if (keys.some((key) => !ENTITY_KEYS.includes(key) || !isOpaqueId(value[key]))) {
    fail('INVALID_LIFECYCLE', 'Entity IDs are invalid')
  }
  return Object.freeze(
    Object.fromEntries(
      ENTITY_KEYS.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]])
    )
  )
}

function normalizeLocation(value) {
  if (
    !hasExactKeys(value, ['entityIds', 'revision', 'view']) ||
    !VIEW_SET.has(value.view) ||
    !isRevision(value.revision)
  ) {
    fail('INVALID_LIFECYCLE', 'Paperclip location is invalid')
  }
  return Object.freeze({
    entityIds: normalizeEntityIds(value.entityIds),
    revision: value.revision,
    view: value.view
  })
}

function normalizeBootstrapContext(value) {
  if (
    !isPlainObject(value) ||
    value.state !== 'ready' ||
    !isOpaqueId(value.companyId) ||
    !isOpaqueId(value.projectId)
  ) {
    fail('INVALID_LIFECYCLE', 'Managed bootstrap receipt is invalid')
  }
  return Object.freeze({
    companyId: value.companyId,
    projectId: value.projectId
  })
}

function enrichMountWithBootstrap(payload, bootstrapEntityIds) {
  const initialLocation = Object.freeze({
    ...payload.initialLocation,
    entityIds: Object.freeze({
      ...payload.initialLocation.entityIds,
      companyId: bootstrapEntityIds.companyId,
      projectId: bootstrapEntityIds.projectId
    })
  })
  return Object.freeze({
    ...payload,
    initialLocation
  })
}

function normalizeMount(value) {
  if (
    !hasExactKeys(value, MOUNT_KEYS) ||
    !isOpaqueId(value.instanceId) ||
    !isOpaqueId(value.rootId) ||
    !isOpaqueId(value.portalId) ||
    value.rootId === value.portalId ||
    !THEME_SET.has(value.theme) ||
    !isRevision(value.revision)
  ) {
    fail('INVALID_LIFECYCLE', 'Paperclip mount is invalid')
  }
  const initialLocation = normalizeLocation(value.initialLocation)
  if (initialLocation.revision !== value.revision) {
    fail('INVALID_LIFECYCLE', 'Mount revisions do not match')
  }
  return Object.freeze({
    initialLocation,
    instanceId: value.instanceId,
    portalId: value.portalId,
    revision: value.revision,
    rootId: value.rootId,
    theme: value.theme
  })
}

function assertDriver(value, methods, label) {
  if (!isPlainObject(value) || methods.some((method) => typeof value[method] !== 'function')) {
    fail('INVALID_LIFECYCLE', `${label} is invalid`)
  }
}

export class PaperclipWorldController {
  #activeInstanceId = null
  #ensurePromise = null
  #instances = new Map()
  #manager
  #runtimeManifest
  #worldSession

  constructor(options) {
    if (!hasExactKeys(options, ['manager', 'runtimeManifest', 'worldSession'])) {
      fail('INVALID_LIFECYCLE', 'World controller options are invalid')
    }
    assertDriver(options.manager, ['ensureReady'], 'Manager')
    assertDriver(
      options.worldSession,
      ['dispose', 'ensureInjected', 'mount', 'navigate', 'release', 'setLocale', 'setTheme'],
      'World session'
    )
    if (!isPlainObject(options.runtimeManifest)) {
      fail('INVALID_LIFECYCLE', 'Runtime manifest is invalid')
    }
    this.#manager = options.manager
    this.#runtimeManifest = options.runtimeManifest
    this.#worldSession = options.worldSession
  }

  async #ensureInjected() {
    if (this.#ensurePromise === null) {
      this.#ensurePromise = Promise.resolve()
        .then(async () => {
          recordControllerObservation('manager-ready-start')
          const readyReceipt = await this.#manager.ensureReady()
          recordControllerObservation('manager-ready-complete')
          return readyReceipt
        })
        .then(async (readyReceipt) => {
          recordControllerObservation('world-ready-start')
          const worldReceipt = await this.#worldSession.ensureInjected(this.#runtimeManifest)
          recordControllerObservation('world-ready-complete')
          return { readyReceipt, worldReceipt }
        })
        .then(({ readyReceipt, worldReceipt }) => {
          if (
            !hasExactKeys(worldReceipt, ['generation']) ||
            !Number.isSafeInteger(worldReceipt.generation) ||
            worldReceipt.generation < 1
          ) {
            fail('INVALID_LIFECYCLE', 'World injection receipt is invalid')
          }
          return Object.freeze({
            bootstrapEntityIds: normalizeBootstrapContext(readyReceipt),
            generation: worldReceipt.generation
          })
        })
        .catch((error) => {
          recordControllerObservation('ensure-failed', error)
          this.#ensurePromise = null
          throw error
        })
    }
    return this.#ensurePromise
  }

  #instance(instanceId) {
    if (!isOpaqueId(instanceId)) fail('INVALID_LIFECYCLE', 'Instance ID is invalid')
    const instance = this.#instances.get(instanceId)
    if (!instance) fail('UNKNOWN_INSTANCE', 'Paperclip instance is unknown')
    return instance
  }

  #assertNextRevision(instance, revision) {
    if (!isRevision(revision)) fail('INVALID_LIFECYCLE', 'Revision is invalid')
    if (revision <= instance.revision) fail('STALE_REVISION', 'Revision did not advance')
  }

  async mount(input) {
    const payload = normalizeMount(input)
    if (this.#activeInstanceId !== null) {
      fail('INVALID_LIFECYCLE', 'A Paperclip workspace root is already active')
    }
    this.#activeInstanceId = payload.instanceId
    try {
      const { bootstrapEntityIds, generation } = await this.#ensureInjected()
      const mountedPayload = enrichMountWithBootstrap(payload, bootstrapEntityIds)
      const result = await this.#worldSession.mount(mountedPayload)
      if (!hasExactKeys(result, ['mounted']) || result.mounted !== true) {
        fail('INVALID_LIFECYCLE', 'World mount receipt is invalid')
      }
      this.#instances.set(payload.instanceId, {
        companyId: bootstrapEntityIds.companyId,
        locale: 'en',
        revision: payload.revision,
        theme: payload.theme
      })
      return Object.freeze({
        generation,
        instanceId: payload.instanceId,
        mounted: true,
        revision: payload.revision
      })
    } catch (error) {
      if (
        this.#activeInstanceId === payload.instanceId &&
        !this.#instances.has(payload.instanceId)
      ) {
        this.#activeInstanceId = null
      }
      throw error
    }
  }

  async navigate(input) {
    if (!hasExactKeys(input, ['instanceId', 'location', 'revision'])) {
      fail('INVALID_LIFECYCLE', 'Paperclip navigation is invalid')
    }
    const instance = this.#instance(input.instanceId)
    this.#assertNextRevision(instance, input.revision)
    const location = normalizeLocation(input.location)
    if (location.revision !== input.revision) {
      fail('INVALID_LIFECYCLE', 'Navigation revisions do not match')
    }
    const payload = Object.freeze({
      instanceId: input.instanceId,
      location,
      revision: input.revision
    })
    // The embedded router has no activity or costs pages. Use the mounted company only.
    const nativeDestination = location.view === 'activity' || location.view === 'costs'
    if (nativeDestination && Object.keys(location.entityIds).length !== 0) {
      fail('INVALID_LIFECYCLE', 'Organization views cannot override the mounted company')
    }
    const result =
      nativeDestination && typeof this.#manager.navigateGovernance === 'function'
        ? await this.#manager.navigateGovernance(location.view, instance.companyId)
        : await this.#worldSession.navigate(payload)
    if (!hasExactKeys(result, ['navigated']) || result.navigated !== true) {
      fail('INVALID_LIFECYCLE', 'World navigation receipt is invalid')
    }
    instance.revision = input.revision
    return Object.freeze({
      instanceId: input.instanceId,
      navigated: true,
      revision: input.revision
    })
  }

  async setTheme(input) {
    if (!hasExactKeys(input, ['instanceId', 'revision', 'theme']) || !THEME_SET.has(input.theme)) {
      fail('INVALID_LIFECYCLE', 'Paperclip theme is invalid')
    }
    const instance = this.#instance(input.instanceId)
    this.#assertNextRevision(instance, input.revision)
    const payload = Object.freeze({ ...input })
    const result = await this.#worldSession.setTheme(payload)
    if (!hasExactKeys(result, ['applied']) || result.applied !== true) {
      fail('INVALID_LIFECYCLE', 'World theme receipt is invalid')
    }
    instance.revision = input.revision
    instance.theme = input.theme
    return Object.freeze({ applied: true, instanceId: input.instanceId, revision: input.revision })
  }

  async setLocale(input) {
    if (
      !hasExactKeys(input, ['instanceId', 'locale', 'revision']) ||
      !LOCALE_SET.has(input.locale)
    ) {
      fail('INVALID_LIFECYCLE', 'Paperclip locale is invalid')
    }
    const instance = this.#instance(input.instanceId)
    this.#assertNextRevision(instance, input.revision)
    const payload = Object.freeze({ ...input })
    const result = await this.#worldSession.setLocale(payload)
    if (!hasExactKeys(result, ['applied']) || result.applied !== true) {
      fail('INVALID_LIFECYCLE', 'World locale receipt is invalid')
    }
    instance.revision = input.revision
    instance.locale = input.locale
    return Object.freeze({ applied: true, instanceId: input.instanceId, revision: input.revision })
  }

  async dispose(input) {
    if (!hasExactKeys(input, ['instanceId', 'revision'])) {
      fail('INVALID_LIFECYCLE', 'Paperclip dispose is invalid')
    }
    const instance = this.#instance(input.instanceId)
    this.#assertNextRevision(instance, input.revision)
    const payload = Object.freeze({ ...input })
    const result = await this.#worldSession.dispose(payload)
    if (!hasExactKeys(result, ['disposed']) || result.disposed !== true) {
      fail('INVALID_LIFECYCLE', 'World dispose receipt is invalid')
    }
    this.#instances.delete(input.instanceId)
    const released = this.#instances.size === 0
    if (released) {
      await this.#worldSession.release()
      this.#ensurePromise = null
      if (this.#activeInstanceId === input.instanceId) this.#activeInstanceId = null
    }
    return Object.freeze({
      disposed: true,
      instanceId: input.instanceId,
      released,
      revision: input.revision
    })
  }
}
