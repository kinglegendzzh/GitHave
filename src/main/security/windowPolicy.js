const { URL } = require('node:url')
const {
  normalizeWorkspaceRoute
} = require('./WorkspaceTabTransferBroker.js')

const ALLOWED_PLATFORMS = Object.freeze(new Set(['darwin', 'linux', 'win32']))
const CLASSIFICATION_KEYS = Object.freeze([
  'appDocumentUrl',
  'candidateUrl',
  'devServerUrl',
  'mode',
  'platform'
])
const IDE_LOCATION_KEYS = Object.freeze([
  'appDocumentUrl',
  'devServerUrl',
  'mode',
  'platform',
  'routeId'
])
const WORKSPACE_LOCATION_KEYS = Object.freeze([
  'appDocumentUrl',
  'devServerUrl',
  'mode',
  'platform',
  'route'
])
const EXTERNAL_PROTOCOLS = Object.freeze(new Set(['http:', 'https:', 'mailto:']))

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

function parseUrl(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 4096 ||
    value !== value.trim()
  ) return null
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function hasCredentials(value) {
  return value.username.length > 0 || value.password.length > 0
}

function isTrustedMainFrameEvent(event, sender = event?.sender) {
  const mainFrame = sender?.mainFrame
  if (!mainFrame || mainFrame.isDestroyed?.()) return false
  if (
    !Number.isSafeInteger(mainFrame.processId) ||
    !Number.isSafeInteger(mainFrame.routingId) ||
    event?.processId !== mainFrame.processId ||
    event?.frameId !== mainFrame.routingId
  ) {
    return false
  }

  const senderFrame = event.senderFrame
  if (!senderFrame) return true
  if (senderFrame.isDestroyed?.()) return false
  return (
    senderFrame.processId === mainFrame.processId &&
    senderFrame.routingId === mainFrame.routingId
  )
}

function parseContext(input, expectedKeys) {
  if (!hasExactKeys(input, expectedKeys)) return null
  if (!ALLOWED_PLATFORMS.has(input.platform)) return null
  if (input.mode !== 'development' && input.mode !== 'production') return null

  const appDocument = parseUrl(input.appDocumentUrl)
  const devServer = parseUrl(input.devServerUrl)
  if (
    !appDocument ||
    appDocument.protocol !== 'file:' ||
    appDocument.hostname !== '' ||
    hasCredentials(appDocument) ||
    appDocument.search !== '' ||
    appDocument.hash !== '' ||
    !devServer ||
    !EXTERNAL_PROTOCOLS.has(devServer.protocol) ||
    devServer.protocol === 'mailto:' ||
    hasCredentials(devServer) ||
    devServer.pathname !== '/' ||
    devServer.search !== '' ||
    devServer.hash !== ''
  ) return null

  return Object.freeze({ appDocument, devServer })
}

function hasAllowedRendererHash(candidate) {
  if (candidate.hash === '' || candidate.hash === '#/ide') return true
  if (!candidate.hash.startsWith('#/')) return false
  try {
    normalizeWorkspaceRoute(candidate.hash.slice(1))
    return true
  } catch {
    return false
  }
}

function isInternalDocument(candidate, input, context) {
  if (hasCredentials(candidate) || candidate.search !== '' || !hasAllowedRendererHash(candidate)) {
    return false
  }
  if (input.mode === 'development') {
    return candidate.origin === context.devServer.origin &&
      candidate.pathname === context.devServer.pathname
  }
  return candidate.protocol === 'file:' &&
    candidate.hostname === context.appDocument.hostname &&
    candidate.pathname === context.appDocument.pathname
}

function classifyExternal(candidate, originalValue) {
  if (!EXTERNAL_PROTOCOLS.has(candidate.protocol) || hasCredentials(candidate)) {
    return Object.freeze({ action: 'deny' })
  }
  if (/%0a|%0d/i.test(originalValue)) return Object.freeze({ action: 'deny' })
  return Object.freeze({ action: 'open-external', url: candidate.href })
}

function classifyNavigation(input) {
  const context = parseContext(input, CLASSIFICATION_KEYS)
  if (!context) return Object.freeze({ action: 'deny' })
  const candidate = parseUrl(input.candidateUrl)
  if (!candidate) return Object.freeze({ action: 'deny' })
  if (isInternalDocument(candidate, input, context)) {
    return Object.freeze({ action: 'allow' })
  }
  return classifyExternal(candidate, input.candidateUrl)
}

function classifyWindowOpen(input) {
  const context = parseContext(input, CLASSIFICATION_KEYS)
  if (!context) return Object.freeze({ action: 'deny' })
  const candidate = parseUrl(input.candidateUrl)
  if (!candidate) return Object.freeze({ action: 'deny' })
  if (isInternalDocument(candidate, input, context)) {
    return Object.freeze({ action: 'deny' })
  }
  return classifyExternal(candidate, input.candidateUrl)
}

function buildInternalIdeLocation(input) {
  const context = parseContext(input, IDE_LOCATION_KEYS)
  if (!context || input.routeId !== 'ide') {
    throw new TypeError('Invalid internal IDE location')
  }
  const target = new URL(
    input.mode === 'development' ? context.devServer.href : context.appDocument.href
  )
  target.hash = '/ide'
  return Object.freeze({ action: 'load-internal', url: target.href })
}

function buildInternalWorkspaceLocation(input) {
  const context = parseContext(input, WORKSPACE_LOCATION_KEYS)
  if (!context) throw new TypeError('Invalid internal workspace location')
  const route = normalizeWorkspaceRoute(input.route)
  const target = new URL(
    input.mode === 'development' ? context.devServer.href : context.appDocument.href
  )
  target.hash = route
  return Object.freeze({ action: 'load-internal', route, url: target.href })
}

module.exports = {
  buildInternalIdeLocation,
  buildInternalWorkspaceLocation,
  classifyNavigation,
  classifyWindowOpen,
  isTrustedMainFrameEvent
}
