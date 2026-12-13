export function shouldOpenDevelopmentDevTools({ environment = process.env, isDevelopment } = {}) {
  return isDevelopment === true && environment.GITHAVE_OPEN_DEVTOOLS !== '0'
}

export function installDevelopmentDevTools({
  environment = process.env,
  isDevelopment,
  schedule = (callback) => setTimeout(callback, 260),
  cancel = (token) => clearTimeout(token),
  win
} = {}) {
  if (!shouldOpenDevelopmentDevTools({ environment, isDevelopment })) return () => {}
  if (!win || typeof win.isDestroyed !== 'function' || win.isDestroyed()) {
    throw new TypeError('Development DevTools window is invalid')
  }

  // Electron throws `Object has been destroyed` when BrowserWindow.webContents is
  // read after the window's `closed` event. Capture the EventEmitter while the
  // window is alive so the disposer never touches the destroyed BrowserWindow.
  const webContents = win.webContents
  if (!webContents || webContents.isDestroyed?.()) {
    throw new TypeError('Development DevTools web contents is invalid')
  }

  let disposed = false
  let documentLoaded = false
  let pendingToken = null

  const ensureVisibleDevTools = () => {
    if (
      disposed ||
      !documentLoaded ||
      win.isDestroyed() ||
      typeof win.isVisible !== 'function' ||
      !win.isVisible() ||
      pendingToken !== null
    ) {
      return
    }
    pendingToken = schedule(() => {
      pendingToken = null
      if (disposed || win.isDestroyed() || webContents.isDestroyed?.() || !win.isVisible()) return
      if (webContents.isDevToolsOpened()) {
        webContents.devToolsWebContents?.focus()
        return
      }
      webContents.openDevTools({ mode: 'detach', activate: true })
    })
  }

  const handleDocumentLoaded = () => {
    documentLoaded = true
    ensureVisibleDevTools()
  }
  const handleWindowShown = () => ensureVisibleDevTools()

  webContents.on('did-finish-load', handleDocumentLoaded)
  win.on('show', handleWindowShown)

  return () => {
    if (disposed) return
    disposed = true
    if (pendingToken !== null) cancel(pendingToken)
    pendingToken = null
    webContents.removeListener('did-finish-load', handleDocumentLoaded)
    win.removeListener('show', handleWindowShown)
  }
}
