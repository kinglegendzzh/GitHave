'use strict'

const crypto = require('node:crypto')

const DESCRIPTOR_KEYS = Object.freeze([
  'closable',
  'history',
  'icon',
  'route',
  'sessionBound',
  'title',
  'titleKey',
  'titleSuffix'
])
const HISTORY_KEYS = Object.freeze(['index', 'stack'])
const EXACT_ROUTES = Object.freeze(
  new Set([
    '/start',
    '/repo',
    '/model',
    '/agent',
    '/agent-runtimes',
    '/paperclip',
    '/module-graphs',
    '/sender',
    '/scan',
    '/search',
    '/report',
    '/commits/history',
    '/term'
  ])
)
const DYNAMIC_ROUTE_ROOTS = Object.freeze(['/finder', '/space'])
const ROUTE_BASE = 'https://githave.invalid/'

function contractError(code, message = code) {
  const error = new TypeError(message)
  error.code = code
  return error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, expectedKeys) {
  if (!isPlainObject(value)) return false
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) return false
  const actual = [...keys].sort()
  const expected = [...expectedKeys].sort()
  return actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
}

function hasControlCharacters(value) {
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function normalizeNullableText(value, maxLength, pattern = null) {
  if (value === null) return null
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maxLength ||
    value !== value.trim() ||
    hasControlCharacters(value) ||
    (pattern && !pattern.test(value))
  ) {
    throw contractError('INVALID_DESCRIPTOR')
  }
  return value
}

function normalizeWorkspaceRoute(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 2048 ||
    value !== value.trim() ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    hasControlCharacters(value) ||
    value.includes('\\')
  ) {
    throw contractError('INVALID_ROUTE')
  }

  let decoded
  try {
    decoded = decodeURIComponent(value)
  } catch {
    throw contractError('INVALID_ROUTE')
  }
  if (hasControlCharacters(decoded) || decoded.includes('\\')) {
    throw contractError('INVALID_ROUTE')
  }
  const decodedPath = decoded.split(/[?#]/, 1)[0]
  if (/(?:^|\/)\.\.?($|\/)/.test(decodedPath)) throw contractError('INVALID_ROUTE')

  let candidate
  try {
    candidate = new URL(value, ROUTE_BASE)
  } catch {
    throw contractError('INVALID_ROUTE')
  }
  if (
    candidate.origin !== new URL(ROUTE_BASE).origin ||
    candidate.username !== '' ||
    candidate.password !== '' ||
    candidate.hash !== ''
  ) {
    throw contractError('INVALID_ROUTE')
  }

  const allowed =
    EXACT_ROUTES.has(candidate.pathname) ||
    DYNAMIC_ROUTE_ROOTS.some(
      (root) => candidate.pathname === root || candidate.pathname.startsWith(`${root}/`)
    )
  if (!allowed) throw contractError('INVALID_ROUTE')

  return `${candidate.pathname}${candidate.search}`
}

function normalizeWorkspaceTabDescriptor(value) {
  if (!hasExactKeys(value, DESCRIPTOR_KEYS)) throw contractError('INVALID_DESCRIPTOR')
  if (value.sessionBound === true) throw contractError('SESSION_BOUND_TAB')
  if (
    value.sessionBound !== false ||
    typeof value.closable !== 'boolean' ||
    typeof value.title !== 'string'
  ) {
    throw contractError('INVALID_DESCRIPTOR')
  }
  if (!hasExactKeys(value.history, HISTORY_KEYS)) throw contractError('INVALID_DESCRIPTOR')
  if (
    !Array.isArray(value.history.stack) ||
    value.history.stack.length < 1 ||
    value.history.stack.length > 32 ||
    !Number.isSafeInteger(value.history.index) ||
    value.history.index < 0 ||
    value.history.index >= value.history.stack.length
  ) {
    throw contractError('INVALID_DESCRIPTOR')
  }

  const history = {
    stack: value.history.stack.map(normalizeWorkspaceRoute),
    index: value.history.index
  }
  const activeRoute = normalizeWorkspaceRoute(value.route)
  if (history.stack[history.index] !== activeRoute) throw contractError('INVALID_DESCRIPTOR')

  return {
    route: activeRoute,
    title: normalizeNullableText(value.title, 120),
    titleKey: normalizeNullableText(value.titleKey, 128, /^[A-Za-z0-9_.-]+$/),
    titleSuffix: normalizeNullableText(value.titleSuffix, 80),
    icon: normalizeNullableText(value.icon, 64, /^mdi-[a-z0-9-]+$/),
    closable: value.closable,
    history
  }
}

function isWebContentsId(value) {
  return Number.isSafeInteger(value) && value > 0
}

function isTransferId(value) {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 128 &&
    /^[A-Za-z0-9._:-]+$/.test(value)
  )
}

class WorkspaceTabTransferBroker {
  constructor({ now = Date.now, randomId = crypto.randomUUID, ttlMs = 30_000 } = {}) {
    if (typeof now !== 'function' || typeof randomId !== 'function') {
      throw new TypeError('WorkspaceTabTransferBroker requires clock and random ID functions')
    }
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 100 || ttlMs > 120_000) {
      throw new TypeError('WorkspaceTabTransferBroker ttlMs is out of range')
    }
    this.now = now
    this.randomId = randomId
    this.ttlMs = ttlMs
    this.transfers = new Map()
  }

  begin({ descriptor, sourceWebContentsId }) {
    if (!isWebContentsId(sourceWebContentsId)) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }

    let normalized
    try {
      normalized = normalizeWorkspaceTabDescriptor(descriptor)
    } catch (error) {
      return { ok: false, error: error?.code || 'INVALID_DESCRIPTOR' }
    }

    this.#pruneExpired()
    const transferId = this.randomId()
    if (!isTransferId(transferId) || this.transfers.has(transferId)) {
      return { ok: false, error: 'TRANSFER_ID_UNAVAILABLE' }
    }
    const expiresAt = this.now() + this.ttlMs
    this.transfers.set(transferId, {
      descriptor: normalized,
      expiresAt,
      sourceWebContentsId,
      state: 'pending',
      targetWebContentsId: null
    })
    return { ok: true, transferId, expiresAt }
  }

  prepareDetach({ transferId, sourceWebContentsId }) {
    const lookup = this.#lookup(transferId)
    if (!lookup.ok) return lookup
    const transfer = lookup.transfer
    if (transfer.sourceWebContentsId !== sourceWebContentsId) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }
    if (transfer.state === 'claimed') {
      return { ok: false, error: 'TRANSFER_ALREADY_CLAIMED' }
    }
    transfer.state = 'detaching'
    return { ok: true, descriptor: transfer.descriptor }
  }

  releaseDetach({ transferId, sourceWebContentsId }) {
    const lookup = this.#lookup(transferId)
    if (!lookup.ok) return lookup
    const transfer = lookup.transfer
    if (transfer.sourceWebContentsId !== sourceWebContentsId) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }
    if (transfer.state !== 'detaching') {
      return { ok: false, error: 'TRANSFER_ALREADY_CLAIMED' }
    }
    transfer.state = 'pending'
    return { ok: true }
  }

  claim({ transferId, targetWebContentsId }) {
    if (!isWebContentsId(targetWebContentsId)) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }
    const lookup = this.#lookup(transferId)
    if (!lookup.ok) return lookup
    const transfer = lookup.transfer
    if (transfer.sourceWebContentsId === targetWebContentsId) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }
    if (transfer.state === 'claimed') {
      return { ok: false, error: 'TRANSFER_ALREADY_CLAIMED' }
    }
    transfer.state = 'claimed'
    transfer.targetWebContentsId = targetWebContentsId
    return { ok: true, transferId, descriptor: transfer.descriptor }
  }

  acknowledge({ transferId, targetWebContentsId }) {
    const lookup = this.#lookup(transferId)
    if (!lookup.ok) return lookup
    const transfer = lookup.transfer
    if (
      transfer.state !== 'claimed' ||
      transfer.targetWebContentsId !== targetWebContentsId
    ) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }
    this.transfers.delete(transferId)
    return {
      ok: true,
      transferId,
      sourceWebContentsId: transfer.sourceWebContentsId
    }
  }

  cancel({ transferId, sourceWebContentsId }) {
    const lookup = this.#lookup(transferId)
    if (!lookup.ok) return lookup
    const transfer = lookup.transfer
    if (transfer.sourceWebContentsId !== sourceWebContentsId) {
      return { ok: false, error: 'UNTRUSTED_SENDER' }
    }
    if (transfer.state === 'claimed') {
      return { ok: false, error: 'TRANSFER_ALREADY_CLAIMED' }
    }
    this.transfers.delete(transferId)
    return { ok: true }
  }

  disposeWebContents(webContentsId) {
    if (!isWebContentsId(webContentsId)) return 0
    let removed = 0
    for (const [transferId, transfer] of this.transfers) {
      if (
        transfer.sourceWebContentsId === webContentsId ||
        transfer.targetWebContentsId === webContentsId
      ) {
        this.transfers.delete(transferId)
        removed += 1
      }
    }
    return removed
  }

  #pruneExpired() {
    const now = this.now()
    for (const [transferId, transfer] of this.transfers) {
      if (transfer.expiresAt < now) this.transfers.delete(transferId)
    }
  }

  #lookup(transferId) {
    if (!isTransferId(transferId)) return { ok: false, error: 'TRANSFER_NOT_FOUND' }
    const transfer = this.transfers.get(transferId)
    if (!transfer) return { ok: false, error: 'TRANSFER_NOT_FOUND' }
    if (transfer.expiresAt < this.now()) {
      this.transfers.delete(transferId)
      return { ok: false, error: 'TRANSFER_EXPIRED' }
    }
    return { ok: true, transfer }
  }
}

module.exports = {
  WorkspaceTabTransferBroker,
  normalizeWorkspaceRoute,
  normalizeWorkspaceTabDescriptor
}
