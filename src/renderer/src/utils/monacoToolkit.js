import { reactive, readonly } from 'vue'

const DEFAULT_MARKER_OWNER = 'filebrowser.monaco'

function isFunction(value) {
  return typeof value === 'function'
}

function normalizeRange(monaco, input) {
  if (!monaco || !input) return null
  if (input instanceof monaco.Range) {
    return input
  }
  const startLine =
    input.startLineNumber ?? input.startLine ?? input.lineNumber ?? input.line ?? 1
  const startColumn = input.startColumn ?? input.column ?? 1
  const endLine = input.endLineNumber ?? input.endLine ?? startLine
  const endColumn = input.endColumn ?? input.column ?? startColumn
  try {
    return new monaco.Range(startLine, startColumn, endLine, endColumn)
  } catch (error) {
    console.warn('[MonacoToolkit] Failed to create range', error)
    return null
  }
}

function cloneOptions(options) {
  if (!options || typeof options !== 'object') return {}
  return { ...options }
}

class MonacoEditorBridge {
  constructor() {
    this._state = reactive({
      ready: false,
      editor: null,
      monaco: null,
      modelUri: null,
      theme: 'vs',
      markerOwner: DEFAULT_MARKER_OWNER
    })
    this._pendingTasks = []
    this._waiters = new Set()
    this._readyCallbacks = new Set()
  }

  get state() {
    return readonly(this._state)
  }

  get editor() {
    return this._state.editor
  }

  get monaco() {
    return this._state.monaco
  }

  register(editor, monaco, options = {}) {
    this._state.editor = editor || null
    this._state.monaco = monaco || editor?.$monaco || this._state.monaco
    this._state.ready = Boolean(this._state.editor && this._state.monaco)
    this._state.markerOwner = options.markerOwner || this._state.markerOwner
    if (options.theme) {
      this._state.theme = options.theme
    }

    const model = editor?.getModel?.()
    this._state.modelUri = model?.uri?.toString?.() || null

    if (this._state.ready) {
      this._flushPendingTasks()
      this._resolveWaiters()
      this._emitReadyCallbacks()
    }

    return this._state.ready
  }

  release() {
    this._state.ready = false
    this._state.editor = null
    this._state.modelUri = null
    // 保留 monaco 引用以便后续等待
  }

  waitForReady({ timeout = 3000, signal } = {}) {
    if (this._state.ready) {
      return Promise.resolve({ editor: this._state.editor, monaco: this._state.monaco })
    }

    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, signal, timer: null, aborted: false }

      if (timeout > 0) {
        entry.timer = setTimeout(() => {
          entry.aborted = true
          this._waiters.delete(entry)
          reject(new Error('MonacoEditorBridge waitForReady timeout'))
        }, timeout)
      }

      if (signal) {
        entry.abortListener = () => {
          if (entry.timer) clearTimeout(entry.timer)
          entry.aborted = true
          this._waiters.delete(entry)
          reject(signal.reason || new DOMException('Aborted', 'AbortError'))
        }
        signal.addEventListener('abort', entry.abortListener, { once: true })
      }

      this._waiters.add(entry)
    })
  }

  onReady(callback, { immediate = true } = {}) {
    if (!isFunction(callback)) {
      return () => {}
    }

    if (immediate && this._state.ready) {
      callback(this._state.editor, this._state.monaco)
      return () => {}
    }

    const entry = { callback }
    this._readyCallbacks.add(entry)
    return () => this._readyCallbacks.delete(entry)
  }

  _emitReadyCallbacks() {
    if (!this._readyCallbacks.size || !this._state.ready) return
    const callbacks = [...this._readyCallbacks]
    this._readyCallbacks.clear()
    callbacks.forEach((item) => {
      try {
        item.callback(this._state.editor, this._state.monaco)
      } catch (error) {
        console.error('[MonacoToolkit] onReady callback failed', error)
      }
    })
  }

  _resolveWaiters() {
    if (!this._waiters.size || !this._state.ready) return
    const payload = { editor: this._state.editor, monaco: this._state.monaco }
    this._waiters.forEach((entry) => {
      if (entry.aborted) return
      if (entry.timer) clearTimeout(entry.timer)
      if (entry.signal && entry.abortListener) {
        entry.signal.removeEventListener('abort', entry.abortListener)
      }
      try {
        entry.resolve(payload)
      } catch (error) {
        console.error('[MonacoToolkit] waitForReady resolve failed', error)
      }
    })
    this._waiters.clear()
  }

  _flushPendingTasks() {
    if (!this._pendingTasks.length || !this._state.ready) return
    const tasks = [...this._pendingTasks]
    this._pendingTasks.length = 0
    tasks.forEach((task) => {
      try {
        const result = task(this._state.editor, this._state.monaco)
        if (result && typeof result.then === 'function') {
          result.catch((error) => {
            console.error('[MonacoToolkit] Deferred task rejected', error)
          })
        }
      } catch (error) {
        console.error('[MonacoToolkit] Deferred task failed', error)
      }
    })
  }

  _runOrQueue(task, { captureResult = false, defaultValue } = {}) {
    if (!isFunction(task)) return defaultValue

    if (this._state.ready && this._state.editor && this._state.monaco) {
      try {
        return task(this._state.editor, this._state.monaco)
      } catch (error) {
        console.error('[MonacoToolkit] Task execution failed', error)
        return defaultValue
      }
    }

    if (captureResult) {
      return new Promise((resolve, reject) => {
        this._pendingTasks.push((editor, monaco) => {
          try {
            resolve(task(editor, monaco))
          } catch (error) {
            console.error('[MonacoToolkit] Deferred task failed', error)
            reject(error)
          }
        })
      })
    }

    this._pendingTasks.push(task)
    return defaultValue
  }

  getModel() {
    return this._state.editor?.getModel?.() || null
  }

  getModelUri() {
    return this._state.modelUri
  }

  setValue(value, { preserveViewState = false } = {}) {
    const task = (editor) => {
      const nextValue = value ?? ''
      let viewState = null
      if (preserveViewState) {
        viewState = editor.saveViewState?.() || null
      }
      editor.setValue(nextValue)
      if (preserveViewState && viewState) {
        editor.restoreViewState?.(viewState)
      }
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  getValue() {
    if (!this._state.ready) return ''
    return this._state.editor?.getValue?.() ?? ''
  }

  updateOptions(options = {}) {
    const normalized = cloneOptions(options)
    const task = (editor) => {
      editor.updateOptions(normalized)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  updateModelLanguage(languageId) {
    if (!languageId) return false
    const task = (editor, monaco) => {
      const model = editor.getModel?.()
      if (!model || !monaco?.editor?.setModelLanguage) return false
      monaco.editor.setModelLanguage(model, languageId)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  ensureTheme(themeId) {
    if (!themeId) return false
    const task = (_editor, monaco) => {
      if (!monaco?.editor?.setTheme) return false
      monaco.editor.setTheme(themeId)
      this._state.theme = themeId
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  layout(dimension) {
    const task = (editor) => {
      editor.layout?.(dimension)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  revealRange(range, { at = 'center', highlight = false } = {}) {
    const task = (editor, monaco) => {
      const normalized = normalizeRange(monaco, range)
      if (!normalized) return false
      if (highlight) {
        editor.setSelection(normalized)
      }
      switch (at) {
        case 'top':
          editor.revealRangeAtTop?.(normalized)
          break
        case 'bottom':
          editor.revealRangeNearTop?.(normalized)
          break
        case 'center-if-outside':
          editor.revealRangeInCenterIfOutsideViewport?.(normalized)
          break
        default:
          editor.revealRangeInCenter?.(normalized)
          break
      }
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  revealLine(lineNumber, column = 1) {
    const task = (editor, monaco) => {
      const position = new monaco.Position(lineNumber, column)
      editor.revealPositionInCenter?.(position)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  setSelection(range) {
    const task = (editor, monaco) => {
      const normalized = normalizeRange(monaco, range)
      if (!normalized) return false
      editor.setSelection(normalized)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  setSelections(selections = []) {
    const task = (editor, monaco) => {
      const normalized = selections
        .map((item) => normalizeRange(monaco, item))
        .filter(Boolean)
      editor.setSelections(normalized)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  getSelection() {
    if (!this._state.ready) return null
    return this._state.editor?.getSelection?.() || null
  }

  getSelections() {
    if (!this._state.ready) return []
    return this._state.editor?.getSelections?.() || []
  }

  async addAction(actionOptions) {
    if (!actionOptions || typeof actionOptions !== 'object') {
      return null
    }
    const result = this._runOrQueue(
      (editor) => editor.addAction(actionOptions) || null,
      { captureResult: true, defaultValue: null }
    )
    return Promise.resolve(result)
  }

  async registerCommand(keybinding, handler, context) {
    if (!isFunction(handler)) return null
    const result = this._runOrQueue(
      (editor) => editor.addCommand(keybinding, handler, context) || null,
      { captureResult: true, defaultValue: null }
    )
    return Promise.resolve(result)
  }

  trigger(source, commandId, payload) {
    const task = (editor) => {
      editor.trigger(source ?? 'monaco-bridge', commandId, payload)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  setMarkers(markers = [], owner = this._state.markerOwner || DEFAULT_MARKER_OWNER) {
    const task = (editor, monaco) => {
      const model = editor.getModel?.()
      if (!model || !monaco?.editor?.setModelMarkers) return false
      monaco.editor.setModelMarkers(model, owner, markers)
      return true
    }
    const result = this._runOrQueue(task, { defaultValue: false })
    return result === true
  }

  clearMarkers(owner = this._state.markerOwner || DEFAULT_MARKER_OWNER) {
    return this.setMarkers([], owner)
  }
}

class MonacoDecorationManager {
  constructor(bridge, namespace = 'default') {
    this.bridge = bridge
    this.namespace = namespace
    this._decorationIds = []
  }

  apply(decorations = []) {
    const task = (editor, monaco) => {
      const nextDecorations = decorations
        .map((item) => this._normalizeDecoration(monaco, item))
        .filter(Boolean)
      this._decorationIds = editor.deltaDecorations(this._decorationIds, nextDecorations)
      return this._decorationIds
    }
    const result = this.bridge._runOrQueue(task, { captureResult: true, defaultValue: [] })
    return Promise.resolve(result)
  }

  clear() {
    const task = (editor) => {
      if (!this._decorationIds.length) return []
      this._decorationIds = editor.deltaDecorations(this._decorationIds, [])
      return this._decorationIds
    }
    const result = this.bridge._runOrQueue(task, { captureResult: true, defaultValue: [] })
    return Promise.resolve(result)
  }

  dispose() {
    return this.clear()
  }

  _normalizeDecoration(monaco, decoration) {
    if (!decoration || typeof decoration !== 'object') return null
    const { range, options } = decoration
    const normalizedRange = normalizeRange(monaco, range)
    if (!normalizedRange) return null
    return {
      range: normalizedRange,
      options: options || {}
    }
  }
}

class MonacoMarkerManager {
  constructor(bridge, owner = DEFAULT_MARKER_OWNER) {
    this.bridge = bridge
    this.owner = owner
  }

  set(markers = []) {
    return this.bridge.setMarkers(markers, this.owner)
  }

  clear() {
    return this.bridge.clearMarkers(this.owner)
  }
}

class MonacoCommandRegistry {
  constructor(bridge) {
    this.bridge = bridge
    this._disposers = new Map()
  }

  async addAction(actionOptions) {
    const disposable = await this.bridge.addAction(actionOptions)
    if (!disposable || !actionOptions?.id) return disposable
    this._disposers.set(actionOptions.id, disposable)
    return disposable
  }

  async addCommand(keybinding, handler, context) {
    const commandId = await this.bridge.registerCommand(keybinding, handler, context)
    return commandId
  }

  disposeAction(actionId) {
    const disposable = this._disposers.get(actionId)
    if (disposable?.dispose) {
      disposable.dispose()
    }
    this._disposers.delete(actionId)
  }

  disposeAll() {
    this._disposers.forEach((disposable) => {
      disposable?.dispose?.()
    })
    this._disposers.clear()
  }
}

export const monacoBridge = new MonacoEditorBridge()

export function createDecorationManager(namespace) {
  return new MonacoDecorationManager(monacoBridge, namespace)
}

export function createMarkerManager(owner) {
  return new MonacoMarkerManager(monacoBridge, owner)
}

export function createCommandRegistry() {
  return new MonacoCommandRegistry(monacoBridge)
}

export function getMonacoRange(range) {
  if (!monacoBridge.monaco) return null
  return normalizeRange(monacoBridge.monaco, range)
}

export default {
  monacoBridge,
  createDecorationManager,
  createMarkerManager,
  createCommandRegistry,
  getMonacoRange
}
