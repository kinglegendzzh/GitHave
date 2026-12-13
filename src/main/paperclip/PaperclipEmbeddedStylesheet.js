export class PaperclipEmbeddedStylesheetError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipEmbeddedStylesheetError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipEmbeddedStylesheetError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

const INSTALLED = Object.freeze({ installed: true })
const INLINE_ONLY = Object.freeze({ installed: false })

function hasClosedThemeBridge(stylesheet) {
  return (
    /\.githave-paperclip-root\s*\{[\s\S]*?--githave-paperclip-theme-bridge\s*:\s*v1\s*;/.test(
      stylesheet
    ) &&
    /\.githave-paperclip-root\[data-paperclip-theme\s*=\s*(?:light|"light"|'light')\s*\]/.test(
      stylesheet
    ) &&
    /\.githave-paperclip-root\[data-paperclip-theme\s*=\s*(?:dark|"dark"|'dark')\s*\]/.test(
      stylesheet
    ) &&
    /\.githave-paperclip-root[\s\S]*?:focus-visible/.test(stylesheet) &&
    /@media\s*\(prefers-reduced-motion\s*:\s*reduce\)/.test(stylesheet) &&
    /@media\s*\(max-width\s*:\s*720px\)/.test(stylesheet)
  )
}

export class PaperclipEmbeddedStylesheet {
  #assetProtocol
  #closed = false
  #generation = 0
  #installPromise = null
  #styleKey = null
  #webContents

  constructor(options) {
    if (
      !hasExactKeys(options, ['assetProtocol', 'webContents']) ||
      !options.assetProtocol ||
      typeof options.assetProtocol.readStylesheet !== 'function' ||
      !options.webContents ||
      typeof options.webContents.insertCSS !== 'function' ||
      typeof options.webContents.removeInsertedCSS !== 'function' ||
      typeof options.webContents.isDestroyed !== 'function'
    ) {
      fail('EMBEDDED_STYLESHEET_INVALID', 'Paperclip embedded stylesheet options are invalid')
    }
    this.#assetProtocol = options.assetProtocol
    this.#webContents = options.webContents
  }

  async #remove(key) {
    if (typeof key !== 'string' || key.length === 0 || this.#webContents.isDestroyed()) return
    await this.#webContents.removeInsertedCSS(key)
  }

  ensureReady() {
    if (this.#closed) {
      return Promise.reject(
        new PaperclipEmbeddedStylesheetError(
          'EMBEDDED_STYLESHEET_CLOSED',
          'Paperclip embedded stylesheet is closed'
        )
      )
    }
    if (this.#installPromise !== null) return this.#installPromise

    const stylesheet = this.#assetProtocol.readStylesheet()
    if (stylesheet === null) {
      this.#installPromise = Promise.resolve(INLINE_ONLY)
      return this.#installPromise
    }
    if (typeof stylesheet !== 'string' || stylesheet.length === 0) {
      return Promise.reject(
        new PaperclipEmbeddedStylesheetError(
          'EMBEDDED_STYLESHEET_INVALID',
          'Paperclip embedded stylesheet is invalid'
        )
      )
    }
    if (!hasClosedThemeBridge(stylesheet)) {
      return Promise.reject(
        new PaperclipEmbeddedStylesheetError(
          'EMBEDDED_STYLESHEET_INVALID',
          'Paperclip embedded stylesheet has no closed theme bridge'
        )
      )
    }

    const generation = this.#generation
    const installPromise = Promise.resolve(
      this.#webContents.insertCSS(stylesheet, { cssOrigin: 'author' })
    )
      .then(async (key) => {
        if (typeof key !== 'string' || key.length === 0) {
          fail('EMBEDDED_STYLESHEET_INSTALL_FAILED', 'Paperclip stylesheet install failed')
        }
        if (this.#closed || generation !== this.#generation) {
          await this.#remove(key)
          return INLINE_ONLY
        }
        this.#styleKey = key
        return INSTALLED
      })
      .catch((error) => {
        if (generation === this.#generation && this.#installPromise === installPromise) {
          this.#installPromise = null
        }
        throw error
      })
    this.#installPromise = installPromise
    return installPromise
  }

  async invalidate() {
    if (this.#closed) return false
    this.#generation += 1
    const pending = this.#installPromise
    const key = this.#styleKey
    this.#installPromise = null
    this.#styleKey = null
    if (pending !== null) await pending.catch(() => undefined)
    await this.#remove(key)
    return true
  }

  async dispose() {
    if (this.#closed) return false
    this.#closed = true
    this.#generation += 1
    const pending = this.#installPromise
    const key = this.#styleKey
    this.#installPromise = null
    this.#styleKey = null
    if (pending !== null) await pending.catch(() => undefined)
    await this.#remove(key)
    return true
  }
}
