const PRESENTATION_KEYS = Object.freeze(['active', 'bounds'])
const BOUNDS_KEYS = Object.freeze(['height', 'width', 'x', 'y'])
const MAX_BOUND = 100_000
const MAX_ZOOM_FACTOR = 5
const MIN_ZOOM_FACTOR = 0.25
const LOAD_TIMEOUT_MS = 20_000

export class PaperclipNativeViewControllerError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipNativeViewControllerError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipNativeViewControllerError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, expectedKeys) {
  if (!isPlainObject(value)) return false
  const actualKeys = Reflect.ownKeys(value)
  if (actualKeys.some((key) => typeof key !== 'string')) return false
  const actual = [...actualKeys].sort()
  const expected = [...expectedKeys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function closedBounds(value, active) {
  if (!hasExactKeys(value, BOUNDS_KEYS)) {
    fail('PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID', 'Native view bounds are invalid')
  }
  const bounds = {}
  for (const key of BOUNDS_KEYS) {
    const coordinate = value[key]
    if (!Number.isSafeInteger(coordinate) || coordinate < 0 || coordinate > MAX_BOUND) {
      fail('PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID', 'Native view bounds are invalid')
    }
    bounds[key] = coordinate
  }
  if (active && (bounds.width === 0 || bounds.height === 0)) {
    fail('PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID', 'Active native view bounds are empty')
  }
  return Object.freeze(bounds)
}

export function closedPresentation(value) {
  if (!hasExactKeys(value, PRESENTATION_KEYS) || typeof value.active !== 'boolean') {
    fail('PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID', 'Native view presentation is invalid')
  }
  return Object.freeze({
    active: value.active,
    bounds: closedBounds(value.bounds, value.active)
  })
}

function closedZoomFactor(value) {
  if (!Number.isFinite(value) || value < MIN_ZOOM_FACTOR || value > MAX_ZOOM_FACTOR) {
    fail('PAPERCLIP_NATIVE_VIEW_ZOOM_INVALID', 'Native view zoom authority is invalid')
  }
  return value
}

function scaleBoundsToParentDip(bounds, zoomFactor, active) {
  const right = bounds.x + bounds.width
  const bottom = bounds.y + bounds.height
  const x = Math.ceil(bounds.x * zoomFactor)
  const y = Math.ceil(bounds.y * zoomFactor)
  const scaledRight = Math.floor(right * zoomFactor)
  const scaledBottom = Math.floor(bottom * zoomFactor)
  const scaled = Object.freeze({
    height: Math.max(0, scaledBottom - y),
    width: Math.max(0, scaledRight - x),
    x,
    y
  })
  if (active && (scaled.width === 0 || scaled.height === 0)) {
    fail('PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID', 'Active native view bounds are empty')
  }
  return scaled
}

function closedStartAuthority(value) {
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    fail('PAPERCLIP_NATIVE_VIEW_AUTHORITY_INVALID', 'Native view authority is invalid')
  }
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    !/^\d+$/u.test(parsed.port) ||
    parsed.pathname !== '/' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    fail('PAPERCLIP_NATIVE_VIEW_AUTHORITY_INVALID', 'Native view authority is invalid')
  }
  return Object.freeze({ origin: parsed.origin, startUrl: parsed.href })
}

function navigationUrl(event, url) {
  if (typeof url === 'string') return url
  return typeof event?.url === 'string' ? event.url : ''
}

function staysWithinAuthority(authorityOrigin, candidate) {
  try {
    return new URL(candidate).origin === authorityOrigin
  } catch {
    return false
  }
}

async function loadNativePage(target, destination) {
  let timer
  try {
    await Promise.race([
      target.webContents.loadURL(destination),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Native view timed out')), LOAD_TIMEOUT_MS)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

export function createPaperclipNativeViewController(input = {}) {
  if (
    !hasExactKeys(input, ['createSession', 'createView', 'managerDriver', 'parentWindow']) ||
    typeof input.createSession !== 'function' ||
    typeof input.createView !== 'function' ||
    !input.managerDriver ||
    typeof input.managerDriver.bindNativeUiSession !== 'function' ||
    !input.parentWindow ||
    typeof input.parentWindow.isDestroyed !== 'function' ||
    !input.parentWindow.contentView ||
    typeof input.parentWindow.contentView.addChildView !== 'function' ||
    typeof input.parentWindow.contentView.removeChildView !== 'function' ||
    !input.parentWindow.webContents ||
    typeof input.parentWindow.webContents.getZoomFactor !== 'function'
  ) {
    throw new TypeError('Invalid Paperclip native view controller input')
  }

  let authority = null
  let attached = false
  let binding = null
  let disposed = false
  let initialization = null
  let latestPresentation = null
  let latestNavigation = null
  let visible = false
  let view = null

  const preventEscapedNavigation = (event, url) => {
    if (!authority || staysWithinAuthority(authority.origin, navigationUrl(event, url))) return
    event?.preventDefault?.()
  }
  const preventWebView = (event) => event?.preventDefault?.()

  function releaseResources() {
    latestNavigation = null
    visible = false
    const releasedView = view
    view = null
    if (releasedView) {
      releasedView.webContents?.removeListener?.('will-navigate', preventEscapedNavigation)
      releasedView.webContents?.removeListener?.('will-redirect', preventEscapedNavigation)
      releasedView.webContents?.removeListener?.('will-attach-webview', preventWebView)
      if (attached && !input.parentWindow.isDestroyed()) {
        input.parentWindow.contentView.removeChildView(releasedView)
      }
      attached = false
      if (releasedView.webContents && !releasedView.webContents.isDestroyed?.()) {
        releasedView.webContents.close()
      }
    }
    binding?.dispose?.()
    binding = null
    authority = null
  }

  async function initialize() {
    const managedSession = input.createSession()
    const nextBinding = input.managerDriver.bindNativeUiSession(managedSession)
    if (
      !nextBinding ||
      typeof nextBinding !== 'object' ||
      typeof nextBinding.startUrl !== 'string' ||
      typeof nextBinding.dispose !== 'function'
    ) {
      nextBinding?.dispose?.()
      fail('PAPERCLIP_NATIVE_VIEW_AUTHORITY_INVALID', 'Native view binding is invalid')
    }
    let nextAuthority
    try {
      nextAuthority = closedStartAuthority(nextBinding.startUrl)
    } catch (error) {
      nextBinding.dispose()
      throw error
    }
    let nextView
    try {
      nextView = input.createView({
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          session: managedSession
        }
      })
    } catch {
      nextBinding.dispose()
      fail('PAPERCLIP_NATIVE_VIEW_CONSTRUCTION_FAILED', 'Native view construction failed')
    }
    if (
      !nextView ||
      typeof nextView.setBounds !== 'function' ||
      typeof nextView.setVisible !== 'function' ||
      !nextView.webContents ||
      typeof nextView.webContents.loadURL !== 'function' ||
      typeof nextView.webContents.setZoomFactor !== 'function' ||
      typeof nextView.webContents.setWindowOpenHandler !== 'function'
    ) {
      nextBinding.dispose()
      fail('PAPERCLIP_NATIVE_VIEW_CONSTRUCTION_FAILED', 'Native view construction failed')
    }

    authority = nextAuthority
    binding = nextBinding
    view = nextView
    nextView.webContents.setWindowOpenHandler(() => Object.freeze({ action: 'deny' }))
    nextView.webContents.on?.('will-navigate', preventEscapedNavigation)
    nextView.webContents.on?.('will-redirect', preventEscapedNavigation)
    nextView.webContents.on?.('will-attach-webview', preventWebView)
    nextView.setVisible(false)
    if (input.parentWindow.isDestroyed()) {
      releaseResources()
      fail('PAPERCLIP_NATIVE_VIEW_PARENT_UNAVAILABLE', 'Native view parent is unavailable')
    }
    try {
      input.parentWindow.contentView.addChildView(nextView)
      attached = true
      await loadNativePage(nextView, nextAuthority.startUrl)
    } catch {
      releaseResources()
      fail('PAPERCLIP_NATIVE_VIEW_LOAD_FAILED', 'Native view failed to load')
    }
    if (disposed) releaseResources()
  }

  async function ensureInitialized() {
    // The view exists while loadURL is still pending. Resizes must join the same load.
    if (initialization) return initialization
    if (view?.webContents.isDestroyed?.() || view?.webContents.isCrashed?.()) releaseResources()
    if (view) return
    initialization = initialize().finally(() => {
      initialization = null
    })
    await initialization
  }

  return Object.freeze({
    async navigateGovernance(destination, companyId) {
      if (
        disposed ||
        !visible ||
        !view ||
        !authority ||
        (destination !== 'activity' && destination !== 'costs') ||
        typeof companyId !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(companyId)
      ) {
        fail('PAPERCLIP_NATIVE_VIEW_UNAVAILABLE', 'Invalid governance destination')
      }
      const navigation = Symbol()
      latestNavigation = navigation
      const current = () =>
        !disposed && visible && latestNavigation === navigation && !input.parentWindow.isDestroyed()
      try {
        const companies = await input.managerDriver.requestSidecar({
          method: 'GET',
          path: '/companies',
          body: null,
          signal: AbortSignal.timeout(5000)
        }).response
        if (!current() || !Array.isArray(companies)) throw new Error('Unavailable')
        const matches = companies.filter((entry) => entry?.id === companyId)
        const prefix = matches[0]?.issuePrefix
        if (
          matches.length !== 1 ||
          typeof prefix !== 'string' ||
          !/^[A-Za-z0-9]{1,16}$/.test(prefix) ||
          companies.filter(
            (entry) => String(entry?.issuePrefix).toUpperCase() === prefix.toUpperCase()
          ).length !== 1
        ) {
          throw new Error('Invalid company binding')
        }
        const target = new URL('/' + prefix + '/' + destination, authority.startUrl)
        if (view.webContents.getURL() !== target.href) await loadNativePage(view, target.href)
        if (!current() || view.webContents.getURL() !== target.href) throw new Error('Superseded')
        return Object.freeze({ navigated: true })
      } catch {
        fail('PAPERCLIP_NATIVE_VIEW_NAVIGATION_FAILED', 'Could not open governance page')
      }
    },
    async setPresentation(value) {
      if (disposed) {
        fail('PAPERCLIP_NATIVE_VIEW_DISPOSED', 'Native view controller is disposed')
      }
      const presentation = closedPresentation(value)
      const zoomFactor = closedZoomFactor(input.parentWindow.webContents.getZoomFactor())
      const nativeBounds = scaleBoundsToParentDip(
        presentation.bounds,
        zoomFactor,
        presentation.active
      )
      latestPresentation = presentation
      if (!presentation.active) latestNavigation = null
      if (presentation.active) await ensureInitialized()
      if (disposed || latestPresentation !== presentation) return presentation
      if (view) {
        if (input.parentWindow.isDestroyed()) {
          fail('PAPERCLIP_NATIVE_VIEW_PARENT_UNAVAILABLE', 'Native view parent is unavailable')
        }
        try {
          view.webContents.setZoomFactor(zoomFactor)
          view.setBounds(nativeBounds)
          view.setVisible(presentation.active)
          visible = presentation.active
        } catch {
          releaseResources()
          fail('PAPERCLIP_NATIVE_VIEW_PRESENTATION_FAILED', 'Native view could not be presented')
        }
      }
      return presentation
    },
    async dispose() {
      if (disposed) return
      disposed = true
      latestPresentation = null
      if (initialization !== null) await initialization.catch(() => undefined)
      releaseResources()
    }
  })
}
