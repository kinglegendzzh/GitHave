const { contextBridge, ipcRenderer, shell, webUtils } = require('electron')
const crypto = require('node:crypto')
const os = require('os')
const fs = require('fs')
const path = require('path')
const { installPaperclipWorldBootstrap } = require('./paperclipWorld')
const paperclipWorldManifest = require('../../config/paperclip-world-capabilities.json')
const {
  HOST_RESOURCE_METHODS,
  decodeHostResourceValue
} = require('../main/paperclip/hostResourceSchemas.js')

const paperclipWorldController = installPaperclipWorldBootstrap({
  contextBridge,
  createClickNonce: () => crypto.randomUUID(),
  createRequestId: () => crypto.randomUUID(),
  document,
  ipcRenderer,
  manifest: paperclipWorldManifest,
  maxCompletedRequestIds: 128,
  maxInFlightRequests: 64,
  now: Date.now,
  readUserActivation: () => navigator.userActivation.isActive,
  redeemActivationChallenge: (input) =>
    ipcRenderer.invoke('githave-paperclip-activation:redeem', input)
})

paperclipWorldController.ready.catch(() => undefined)

const installProgressCallbacks = new Set()

async function getFileStats(filePath) {
  try {
    const stats = await fs.promises.stat(filePath)
    // 返回一个 plain object，用于在渲染进程中直接使用
    return {
      isDirectory: stats.isDirectory(),
      isFile: stats.isFile(),
      size: stats.size
      // 可根据需要添加其他属性
    }
  } catch (error) {
    console.error('getFileStats 错误:', error, '路径:', filePath)
    throw error
  }
}

// 批量 stat：一次 IPC 处理一组路径，大幅减少大仓库扫描的 roundtrip 开销
// 返回与入参等长的数组，元素形如 { ok, data?, error?: { code, message } }
async function getFileStatsBatch(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return []
  return Promise.all(
    paths.map(async (p) => {
      try {
        const stats = await fs.promises.stat(p)
        return {
          ok: true,
          data: {
            isDirectory: stats.isDirectory(),
            isFile: stats.isFile(),
            size: stats.size
          }
        }
      } catch (error) {
        return {
          ok: false,
          error: { code: error.code || 'ERROR', message: error.message || String(error) }
        }
      }
    })
  )
}

// 封装注册监听器函数
function onInstallProgress(callback) {
  if (installProgressCallbacks.size === 0) {
    // 第一次注册时，监听 install-progress 事件
    ipcRenderer.on('install-progress', (event, data) => {
      // 调用所有注册的回调函数
      installProgressCallbacks.forEach((cb) => cb(data))
    })
  }
  installProgressCallbacks.add(callback)
}

// 封装移除特定的监听器函数
function removeInstallProgressListener(callback) {
  installProgressCallbacks.delete(callback)
  // 如果没有剩余监听器，则移除 ipcRenderer 上的事件监听
  if (installProgressCallbacks.size === 0) {
    ipcRenderer.removeAllListeners('install-progress')
  }
}

// 封装移除所有 install-progress 监听器的函数
function clearInstallProgressListeners() {
  installProgressCallbacks.clear()
  ipcRenderer.removeAllListeners('install-progress')
}

// Install before Vue mounts, including first-run onboarding. Only the workspace
// consumes a repository transfer. Other screens can still receive sign-in events.
const pendingProtocol = []
const protocolListeners = new Map()
function isTransfer(data) {
  return ['import', 'clone', 'invalid-transfer'].includes(data.route)
}
function receiveProtocol(_event, data) {
  const targets = [...protocolListeners].filter(([, workspace]) => !isTransfer(data) || workspace)
  if (!targets.length) {
    if (pendingProtocol.length >= 16) pendingProtocol.shift()
    pendingProtocol.push(data)
    return
  }
  for (const [callback] of targets) callback(data)
}
ipcRenderer.on('protocol-url', receiveProtocol)
function subscribeProtocol(callback, workspace) {
  protocolListeners.set(callback, workspace)
  for (const data of [...pendingProtocol]) {
    if (isTransfer(data) && !workspace) continue
    pendingProtocol.splice(pendingProtocol.indexOf(data), 1)
    callback(data)
    if (!protocolListeners.has(callback)) break
  }
  return () => protocolListeners.delete(callback)
}

const api = {
  // 封装通用的 ipcRenderer.invoke 方法
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  // 当前用户的 home 目录
  homeDir: os.homedir(),
  // 临时目录
  tmpdir: os.tmpdir(),
  // 暴露 shell 模块（慎用：仅建议将确定安全的功能暴露出去）
  shell: shell,
  // 专门封装 openPathWithApp 接口
  openPathWithApp: (targetPath, appPath) =>
    ipcRenderer.invoke('open-path-with-app', targetPath, appPath),

  // Electron 32+ 起 File.path 被移除，必须用 webUtils.getPathForFile 才能
  // 从拖拽 DataTransfer 的 File 对象拿到本地绝对路径。
  // 调用方应当 try/catch，若 file 不是 File 对象或 webUtils 不可用会抛错或返回空串。
  getPathForFile: (file) => {
    try {
      return webUtils && typeof webUtils.getPathForFile === 'function'
        ? webUtils.getPathForFile(file)
        : ''
    } catch {
      return ''
    }
  },

  // 文件/目录操作
  openDirectory: async (options) => await ipcRenderer.invoke('dialog:openDirectory', options),
  readDirectory: async (dirPath) => await ipcRenderer.invoke('read-directory', dirPath),
  readFile: async (filePath, options = {}) =>
    await ipcRenderer.invoke('read-file', filePath, options),
  readImageBlob: async (filePath) => await ipcRenderer.invoke('read-image-blob', filePath),
  createReadStream: async (filePath, options) => {
    // Check if file exists and get its stats
    try {
      const stats = await fs.promises.stat(filePath)
      if (stats.size > 10 * 1024 * 1024) {
        // Files larger than 10MB
        // For large files, read in chunks using IPC
        return ipcRenderer.invoke('read-file-chunks', filePath, options)
      } else {
        // For smaller files, read the entire content at once
        const content = await fs.promises.readFile(filePath, options)
        return content.toString(options?.encoding || 'utf8')
      }
    } catch (error) {
      console.error('Error reading file stream:', error)
      throw error
    }
  },

  // 配置文件操作
  readConfig: async (configPath) => await ipcRenderer.invoke('read-config', configPath),
  readFmConfig: async (configPath) => await ipcRenderer.invoke('read-fm-config', configPath),
  writeConfig: async (configPath, data) =>
    await ipcRenderer.invoke('write-config', configPath, data),

  // 启动外部进程
  // 停止 app 进程
  stopApp: async () => {
    try {
      const result = await ipcRenderer.invoke('stop-app')
      console.log('[preload.js] stop-app result:', result)
      return result
    } catch (error) {
      console.error('[preload.js] stop-app error:', error)
      throw error
    }
  },

  // 启动 app 进程，configPath 为启动参数之一
  startApp: async (configPath) => {
    try {
      const result = await ipcRenderer.invoke('start-app', configPath)
      console.log('[preload.js] start-app result:', result)
      return result
    } catch (error) {
      console.error('[preload.js] start-app error:', error)
      throw error
    }
  },

  // 停止 bot 进程
  stopBot: async () => {
    try {
      const result = await ipcRenderer.invoke('stop-bot')
      console.log('[preload.js] stop-bot result:', result)
      return result
    } catch (error) {
      console.error('[preload.js] stop-bot error:', error)
      throw error
    }
  },

  // 启动 bot 进程，configPath 为启动参数之一
  startBot: async (configPath) => {
    try {
      const result = await ipcRenderer.invoke('start-bot', configPath)
      console.log('[preload.js] start-bot result:', result)
      return result
    } catch (error) {
      console.error('[preload.js] start-bot error:', error)
      throw error
    }
  },

  // 健康检查接口
  checkBotHealth: () => ipcRenderer.invoke('check-bot-health'),
  checkAppHealth: () => ipcRenderer.invoke('check-app-health'),

  sysConfig: (options) => ipcRenderer.invoke('sys-config', options),
  fmConfig: (options) => ipcRenderer.invoke('fm-config', options),

  // 路径/系统工具接口
  getAppPathIPC: async (appName) => await ipcRenderer.invoke('get-app-path', appName),
  checkPathExists: async (targetPath) => await ipcRenderer.invoke('check-path-exists', targetPath),

  // 其他系统检测与模型管理
  checkOllamaIPC: async () => await ipcRenderer.invoke('check-ollama'),
  checkModelDeployment: async (models) =>
    await ipcRenderer.invoke('check-model-deployment', models),
  installModels: async (modelsToInstall) =>
    await ipcRenderer.invoke('install-models', modelsToInstall),
  fs: {
    ...fs,
    promises: fs.promises
  },
  getFileStats: getFileStats,
  getFileStatsBatch: getFileStatsBatch,
  path: {
    extname: (filePath) => path.extname(filePath),
    basename: (filePath) => path.basename(filePath),
    dirname: (filePath) => path.dirname(filePath),
    join: (...paths) => path.join(...paths),
    resolve: (...paths) => path.resolve(...paths),
    relative: (from, to) => path.relative(from, to),
    isAbsolute: (p) => path.isAbsolute(p),
    sep: path.sep
  },

  onInstallProgress,
  removeInstallProgressListener,
  clearInstallProgressListeners,

  platform: process.platform,
  env: process.env,

  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),
  getDocumentsPath: () => ipcRenderer.invoke('get-documents-path'),
  getResourcePath: (filePath) => ipcRenderer.invoke('get-resource-path', filePath),

  /* ─── 代理配置 ─── */
  getProxyConfig: () => ipcRenderer.invoke('get-proxy-config'),
  reDetectProxy: () => ipcRenderer.invoke('re-detect-proxy'),
  setProxy: (proxySettings) => ipcRenderer.invoke('set-proxy', proxySettings),
  clearProxy: () => ipcRenderer.invoke('clear-proxy'),
  debugProxyDetection: () => ipcRenderer.invoke('debug-proxy-detection'),
  openNewWindow: (url) => ipcRenderer.send('open-new-window', url),
  openNewWindowIDE: (url) => ipcRenderer.send('open-new-window-ide', url),
  /* ─── 窗口缩放 ─── */
  setZoomFactor: (factor) => ipcRenderer.invoke('set-zoom-factor', factor),
  getZoomFactor: () => ipcRenderer.invoke('get-zoom-factor'),

  normalize: (p) => path.normalize(p),
  sep: path.sep,

  checkPythonIPC: async () => await ipcRenderer.invoke('check-python'),
  listModels: async () => await ipcRenderer.invoke('list-models'),
  checkModelInstalled: (model) => ipcRenderer.invoke('check-model-installed', model),
  // 在 writeConfig 旁边添加
  saveFile: async (filePath, data) => await ipcRenderer.invoke('save-file', filePath, data),

  // 文件操作接口
  createDirectory: async (dirPath) => await ipcRenderer.invoke('create-directory', dirPath),
  deleteFile: async (filePath) => await ipcRenderer.invoke('delete-file', filePath),
  copyFile: async (sourcePath, targetPath) =>
    await ipcRenderer.invoke('copy-file', sourcePath, targetPath),
  moveFile: async (sourcePath, targetPath) =>
    await ipcRenderer.invoke('move-file', sourcePath, targetPath),
  showItemInFolder: async (filePath) => await ipcRenderer.invoke('show-item-in-folder', filePath),
  showMessageBox: async (options) => await ipcRenderer.invoke('show-message-box', options),

  // 启动 fm_http 进程
  startFmHttp: async (configPath) => {
    try {
      const result = await ipcRenderer.invoke('start-fm_http', configPath)
      console.log('[preload.js] start-fm_http result:', result)
      return result
    } catch (error) {
      console.error('[preload.js] start-fm_http error:', error)
      throw error
    }
  },

  // 停止 fm_http 进程
  stopFmHttp: async () => {
    try {
      const result = await ipcRenderer.invoke('stop-fm_http')
      console.log('[preload.js] stop-fm_http result:', result)
      return result
    } catch (error) {
      console.error('[preload.js] stop-fm_http error:', error)
      throw error
    }
  },

  // 检查 fm_http 健康状态
  checkFmHttpHealth: () => ipcRenderer.invoke('check-fm_http-health'),

  // ── spec-005: GitHave API token 桥（main 进程内存 + bin/config.yaml 持久化） ─
  // token 不进 console.log；preload 这里也只透传 channel
  setApiToken: (token) => ipcRenderer.invoke('api-token:set', token),
  clearApiToken: () => ipcRenderer.invoke('api-token:clear'),
  getApiToken: () => ipcRenderer.invoke('api-token:get'),

  checkMemoryFlashStatus: async (localPath) => {
    const { exists, indexing, hasDb, hasFullIndex, moduleAnalyzing } = await ipcRenderer.invoke(
      'check-memory-flash',
      {
        local_path: localPath
      }
    )
    return { exists, indexing, hasDb, hasFullIndex, moduleAnalyzing }
  },

  removeModels: (modelName) => ipcRenderer.invoke('remove-models', modelName),
  // 检测 Pandoc 安装状态
  checkPandocIPC: async () => {
    return await ipcRenderer.invoke('checkPandocIPC')
  },
  checkGitIPC: async () => {
    return await ipcRenderer.invoke('checkGitIPC')
  },

  // Terminal IPC methods
  terminalInit: (options) => ipcRenderer.invoke('terminal-init', options),
  terminalWrite: (data) => ipcRenderer.invoke('terminal-write', data),
  terminalResize: (size) => ipcRenderer.invoke('terminal-resize', size),
  onTerminalOutput: (callback) => {
    ipcRenderer.on('terminal-data', (event, data) => callback(data))
  },
  removeTerminalOutputListener: () => {
    ipcRenderer.removeAllListeners('terminal-data')
  },
  terminalDestroy: (terminalId) => ipcRenderer.invoke('terminal-destroy', { terminalId }),
  onTerminalExit: (callback) => {
    ipcRenderer.on('terminal-exit', (event, data) => callback(data))
  },

  // Git command IPC method
  gitCommand: (options) => ipcRenderer.invoke('git-command', options),

  // Execute command IPC method
  executeCommand: async (command) => {
    try {
      const result = await ipcRenderer.invoke('execute-command', command)
      return result
    } catch (error) {
      console.error('[preload.js] execute-command error:', error)
      throw error
    }
  },

  // 网络速度监控相关API
  getNetworkSpeed: async () => {
    try {
      const result = await ipcRenderer.invoke('get-network-speed')
      return result
    } catch (error) {
      console.error('[preload.js] get-network-speed error:', error)
      throw error
    }
  },

  startNetworkMonitor: async () => {
    try {
      const result = await ipcRenderer.invoke('start-network-monitor')
      return result
    } catch (error) {
      console.error('[preload.js] start-network-monitor error:', error)
      throw error
    }
  },

  stopNetworkMonitor: async () => {
    try {
      const result = await ipcRenderer.invoke('stop-network-monitor')
      return result
    } catch (error) {
      console.error('[preload.js] stop-network-monitor error:', error)
      throw error
    }
  },

  // 监听网络速度更新事件
  onNetworkSpeedUpdate: (callback) => {
    ipcRenderer.on('network-speed-update', (event, data) => callback(data))
  },

  // 移除网络速度更新监听器
  removeNetworkSpeedListener: () => {
    ipcRenderer.removeAllListeners('network-speed-update')
  },

  getStaticFileList: (dirPath, subPath, isDir) =>
    ipcRenderer.invoke('get-static-file-list', dirPath, subPath, isDir),

  // 包管理接口
  checkDependenciesStatus: () => ipcRenderer.invoke('check-dependencies-status'),
  installRequiredPackages: () => ipcRenderer.invoke('install-required-packages'),
  installPackage: (pkgName) => ipcRenderer.invoke('install-package', pkgName),

  // 检查 Homebrew 是否安装
  checkBrewInstalled: () => ipcRenderer.invoke('check-brew-installed'),
  checkBrewInstalledIPC: () => ipcRenderer.invoke('check-brew-installed'),

  // 监听安装日志事件
  onInstallLog: (callback) => {
    const listener = (event, logData) => callback(logData)
    ipcRenderer.on('install-log', listener)
    // 返回移除监听器的函数
    return () => ipcRenderer.removeListener('install-log', listener)
  },

  // 启动服务日志监听
  startServiceLog: () => ipcRenderer.invoke('start-service-log'),

  // 监听服务启动日志事件
  onServiceLog: (callback) => {
    const listener = (event, logData) => callback(logData)
    ipcRenderer.on('service-log', listener)
    // 返回移除监听器的函数
    return () => ipcRenderer.removeListener('service-log', listener)
  },

  // 停止服务日志监听
  stopServiceLog: () => ipcRenderer.invoke('stop-service-log'),

  // 启动Winston日志监听
  startWinstonLog: () => ipcRenderer.invoke('start-winston-log'),

  // 监听Winston日志事件
  onWinstonLog: (callback) => {
    const listener = (event, logData) => callback(logData)
    ipcRenderer.on('winston-log', listener)
    // 返回移除监听器的函数
    return () => ipcRenderer.removeListener('winston-log', listener)
  },

  // 停止Winston日志监听
  stopWinstonLog: () => ipcRenderer.invoke('stop-winston-log'),

  // 启动子进程日志监听
  startChildProcessLog: () => ipcRenderer.invoke('start-child-process-log'),

  // 监听子进程日志事件
  onChildProcessLog: (callback) => {
    const listener = (event, logData) => callback(logData)
    ipcRenderer.on('child-process-log', listener)
    // 返回移除监听器的函数
    return () => ipcRenderer.removeListener('child-process-log', listener)
  },

  // 停止子进程日志监听
  stopChildProcessLog: () => ipcRenderer.invoke('stop-child-process-log'),

  zipFiles: (dirPath, output) => ipcRenderer.invoke('zip-files', dirPath, output),
  unzipFile: (zipFile, outputDir) => ipcRenderer.invoke('unzip-file', zipFile, outputDir),
  tarGzFiles: (dirPath, output) => ipcRenderer.invoke('tar-gz-files', dirPath, output),
  untarGzFile: (tarFile, outputDir) => ipcRenderer.invoke('untar-gz-file', tarFile, outputDir),
  extractTarGz: (ticket, repoId) =>
    ipcRenderer.invoke('untar-gz-file', ticket, repoId, 'portal-index'),
  /**
   * Get file stats (size in bytes) for a given path.
   * Usage: window.electron.stat('/path/to/file')
   * Returns: { size: number } or throws on error
   */
  stat: (filePath) => {
    try {
      const stats = fs.statSync(filePath)
      return { size: stats.size }
    } catch (err) {
      console.error('stat error:', err)
      return { size: -1, error: err.message }
    }
  },
  /**
   * 判断给定文件是否为文本文件
   * @param filePath 绝对路径
   * @returns Promise<boolean>
   */
  async isText(filePath) {
    return ipcRenderer.invoke('is-text-file', filePath)
  },

  /**
   * 监听协议调用（可多次）
   * @param {(data:{route:string,repo:string,tab:string,token:string,user_id:string,username:string,email:string,timestamp:string,verified:string,github:string,download:string,filename:string,owner:string,branch:string,description:string,isPrivate:boolean,raw:string})=>void} callback
   * @returns {() => void} unsubscribe
   */
  onProtocolUrl(callback, workspace = false) {
    return subscribeProtocol(callback, workspace === true)
  },

  /**
   * 仅监听一次协议调用（自动取消）
   * @param {(data:{route:string,repo:string,tab:string,token:string,user_id:string,username:string,email:string,timestamp:string,verified:string,github:string,download:string,filename:string,owner:string,branch:string,description:string,isPrivate:boolean,raw:string})=>void} callback
   */
  onceProtocolUrl(callback) {
    const once = (data) => {
      protocolListeners.delete(once)
      callback(data)
    }
    subscribeProtocol(once, true)
  },

  /**
   * 移除协议监听（保持向后兼容）
   */
  removeProtocolListener() {
    protocolListeners.clear()
  },

  /* ─── 自动更新相关 ─── */
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  startDownload: () => ipcRenderer.invoke('start-download'),
  cancelUpdateDownload: () => ipcRenderer.invoke('cancel-update-download'),
  openMacUpdate: () => ipcRenderer.invoke('open-mac-update'),
  showMacUpdateInFolder: () => ipcRenderer.invoke('show-mac-update-in-folder'),
  openMacReleasePage: () => ipcRenderer.invoke('open-mac-release-page'),
  openMacUpdateAndQuit: () => ipcRenderer.invoke('open-mac-update-and-quit'),
  quitInstall: () => ipcRenderer.invoke('quit-install'),
  setPaperclipProfessionalView: (presentation) =>
    ipcRenderer.invoke('githave-paperclip-native-view:set-presentation', presentation),
  onUpdateMessage: (callback) => {
    const listener = (event, data) => callback(data)
    ipcRenderer.on('message', listener)
    return () => ipcRenderer.removeListener('message', listener)
  },
  onDownloadProgress: (callback) => {
    const listener = (event, data) => callback(data)
    ipcRenderer.on('downloadProgress', listener)
    return () => ipcRenderer.removeListener('downloadProgress', listener)
  },
  onUpdateDownloaded: (callback) => {
    const listener = (event, data) => callback(data)
    ipcRenderer.on('isUpdateNow', listener)
    return () => ipcRenderer.removeListener('isUpdateNow', listener)
  }
}

const workspaceTabsApi = Object.freeze({
  beginTransfer: (descriptor) => ipcRenderer.sendSync('workspace-tabs:begin', descriptor),
  claimTransfer: (transferId) =>
    ipcRenderer.invoke('workspace-tabs:claim', { transferId }),
  acknowledgeTransfer: (transferId) =>
    ipcRenderer.invoke('workspace-tabs:acknowledge', { transferId }),
  detachTransfer: (transferId, screenX, screenY) =>
    ipcRenderer.invoke('workspace-tabs:detach', { transferId, screenX, screenY }),
  cancelTransfer: (transferId) =>
    ipcRenderer.invoke('workspace-tabs:cancel', { transferId }),
  getBootstrap: () => ipcRenderer.invoke('workspace-tabs:bootstrap'),
  onTransferCompleted: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('callback must be a function')
    const listener = (_event, receipt) => callback(receipt)
    ipcRenderer.on('workspace-tabs:completed', listener)
    return () => ipcRenderer.removeListener('workspace-tabs:completed', listener)
  }
})

// 使用 contextBridge 向渲染进程暴露安全 API，对外命名为 electron
contextBridge.exposeInMainWorld('githaveWorkspaceTabs', workspaceTabsApi)
contextBridge.exposeInMainWorld('electron', api)

const paperclipSurfaceManifest = require('../../config/paperclip-surface-capabilities.json')
const paperclipShellContract = paperclipSurfaceManifest.globals.find(
  (entry) => entry.globalName === 'githavePaperclipShell'
)

function paperclipSurfaceError(code) {
  const error = new Error(code)
  error.name = 'PaperclipSurfaceError'
  error.code = code
  return error
}

function failPaperclipSurface(code = 'INVALID_PAPERCLIP_SURFACE') {
  throw paperclipSurfaceError(code)
}

function isPaperclipPlainObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === '[object Object]'
  )
}

function freezePaperclipValue(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) freezePaperclipValue(child)
  return Object.freeze(value)
}

function validatePaperclipSchema(schema, value, depth = 0) {
  if (depth > 32 || !isPaperclipPlainObject(schema)) failPaperclipSurface()
  if (Object.hasOwn(schema, 'oneOf')) {
    let matches = 0
    for (const schemaId of schema.oneOf) {
      try {
        validatePaperclipSchema(paperclipSurfaceManifest.schemas[schemaId], value, depth + 1)
        matches += 1
      } catch (error) {
        if (error?.code !== 'INVALID_PAPERCLIP_SURFACE') throw error
      }
    }
    if (matches !== 1) failPaperclipSurface()
    return
  }

  if (schema.type === 'object') {
    if (!isPaperclipPlainObject(value)) failPaperclipSurface()
    const keys = Reflect.ownKeys(value)
    if (
      keys.some((key) => typeof key !== 'string') ||
      keys.some((key) => !Object.hasOwn(schema.properties, key)) ||
      schema.required.some((key) => !Object.hasOwn(value, key))
    ) {
      failPaperclipSurface()
    }
    for (const key of keys) {
      validatePaperclipSchema(schema.properties[key], value[key], depth + 1)
    }
    return
  }

  if (schema.type === 'string') {
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      value.length > schema.maxLength ||
      (Array.isArray(schema.enum) && !schema.enum.includes(value))
    ) {
      failPaperclipSurface()
    }
    return
  }

  if (schema.type === 'integer') {
    if (!Number.isSafeInteger(value) || value < schema.minimum || value > schema.maximum) {
      failPaperclipSurface()
    }
    return
  }

  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') failPaperclipSurface()
    return
  }

  if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > schema.maxItems) failPaperclipSurface()
    for (const entry of value) validatePaperclipSchema(schema.items, entry, depth + 1)
    return
  }

  failPaperclipSurface()
}

function decodePaperclipSurfaceValue(schemaId, value, maximumBytes) {
  let serialized
  try {
    serialized = JSON.stringify(value)
  } catch {
    failPaperclipSurface()
  }
  if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > maximumBytes) {
    failPaperclipSurface()
  }
  let candidate
  try {
    candidate = structuredClone(value)
  } catch {
    failPaperclipSurface()
  }
  const schema = paperclipSurfaceManifest.schemas[schemaId]
  if (!schema) failPaperclipSurface()
  validatePaperclipSchema(schema, candidate)
  return freezePaperclipValue(candidate)
}

function paperclipShellMethod(key) {
  const method = paperclipShellContract?.methods.find((entry) => entry.key === key)
  if (!method) failPaperclipSurface()
  return method
}

async function invokePaperclipShell(key, input) {
  const method = paperclipShellMethod(key)
  const request = decodePaperclipSurfaceValue(method.requestSchemaId, input, method.maxRequestBytes)
  const result = await ipcRenderer.invoke(method.channel, request)
  return decodePaperclipSurfaceValue(method.resultSchemaId, result, method.maxResultBytes)
}

const paperclipHostIntentMethod = paperclipShellMethod('onHostIntent')
const paperclipActivationChannels = Object.fromEntries(
  paperclipSurfaceManifest.internalChannels.map((entry) => [entry.direction, entry])
)
const paperclipActivationChallengeChannel = paperclipActivationChannels['main-to-preload']
const paperclipActivationRedeemChannel = paperclipActivationChannels['preload-to-main']
const paperclipHostIntentSubscribers = new Set()
const paperclipHostIntents = new Map()
const paperclipActivationChallenges = new Map()
let activePaperclipClick = null

function receivePaperclipHostIntent(_event, value) {
  try {
    const intent = decodePaperclipSurfaceValue(
      paperclipHostIntentMethod.eventSchemaId,
      value,
      paperclipHostIntentMethod.maxEventBytes
    )
    if (intent.intent === 'terminal.pending') {
      paperclipHostIntents.set(intent.launchGrantId, intent)
    }
    for (const subscriber of paperclipHostIntentSubscribers) subscriber(intent)
  } catch {
    // Invalid Main events never become renderer authority.
  }
}

function receivePaperclipActivationChallenge(_event, value) {
  try {
    const challenge = decodePaperclipSurfaceValue(
      paperclipActivationChallengeChannel.schemaId,
      value,
      4096
    )
    paperclipActivationChallenges.set(challenge.activationControlId, challenge)
  } catch {
    // Private challenges are fail-closed and never reflected to the public surface.
  }
}

function paperclipClickPath(event) {
  if (typeof event?.composedPath !== 'function') return []
  const value = event.composedPath()
  return Array.isArray(value) ? value : []
}

function capturePaperclipActivationClick(event) {
  activePaperclipClick = null
  if (
    event?.isTrusted !== true ||
    document.hidden === true ||
    document.visibilityState !== 'visible' ||
    (typeof document.hasFocus === 'function' && document.hasFocus() !== true)
  ) {
    return
  }
  const keyboardButtonClick = event.detail === 0 && event.target?.tagName === 'BUTTON'
  const primaryPointerClick = event.button === 0 && event.detail > 0
  if (!keyboardButtonClick && !primaryPointerClick) return

  const pathIds = new Set(
    paperclipClickPath(event)
      .map((entry) => entry?.id)
      .filter((entry) => typeof entry === 'string')
  )
  for (const [launchGrantId, intent] of paperclipHostIntents) {
    if (!pathIds.has(intent.activationControlId)) continue
    const challenge = paperclipActivationChallenges.get(intent.activationControlId)
    if (
      !challenge ||
      challenge.generation !== intent.generation ||
      challenge.instanceId !== intent.instanceId
    ) {
      continue
    }
    activePaperclipClick = Object.freeze({
      challenge,
      clickNonce: crypto.randomUUID(),
      intent,
      launchGrantId
    })
    return
  }
}

function clearPaperclipActivationClick() {
  activePaperclipClick = null
}

function onPaperclipHostIntent(listener) {
  if (typeof listener !== 'function') failPaperclipSurface()
  let subscribed = true
  paperclipHostIntentSubscribers.add(listener)
  return Object.freeze(() => {
    if (!subscribed) return
    subscribed = false
    paperclipHostIntentSubscribers.delete(listener)
  })
}

async function redeemPaperclipLaunchGrant(input) {
  const method = paperclipShellMethod('redeemLaunchGrant')
  const request = decodePaperclipSurfaceValue(method.requestSchemaId, input, method.maxRequestBytes)
  if (request.expectedIntent !== 'terminal.pending') {
    const result = await ipcRenderer.invoke(method.channel, request)
    return decodePaperclipSurfaceValue(method.resultSchemaId, result, method.maxResultBytes)
  }
  const click = activePaperclipClick
  if (
    !click ||
    click.launchGrantId !== request.launchGrantId ||
    click.intent.intent !== request.expectedIntent ||
    navigator.userActivation?.isActive !== true
  ) {
    throw paperclipSurfaceError('USER_ACTIVATION_REQUIRED')
  }

  activePaperclipClick = null
  paperclipHostIntents.delete(click.launchGrantId)
  paperclipActivationChallenges.delete(click.challenge.activationControlId)
  const privateRequest = freezePaperclipValue({
    activationControlId: click.challenge.activationControlId,
    challengeId: click.challenge.challengeId,
    clickNonce: click.clickNonce,
    generation: click.challenge.generation,
    instanceId: click.challenge.instanceId,
    method: click.challenge.method,
    requestPayload: click.challenge.requestPayload,
    sessionId: request.launchGrantId
  })
  decodePaperclipSurfaceValue(paperclipActivationRedeemChannel.schemaId, privateRequest, 4096)
  const redeemed = await ipcRenderer['invoke'](
    paperclipActivationRedeemChannel.channel,
    privateRequest
  )
  if (redeemed !== true) throw paperclipSurfaceError('USER_ACTIVATION_REQUIRED')
  const result = await ipcRenderer.invoke(method.channel, request)
  return decodePaperclipSurfaceValue(method.resultSchemaId, result, method.maxResultBytes)
}

ipcRenderer.on(paperclipHostIntentMethod.channel, receivePaperclipHostIntent)
ipcRenderer.on(paperclipActivationChallengeChannel.channel, receivePaperclipActivationChallenge)
document.addEventListener('click', capturePaperclipActivationClick, true)
document.addEventListener('click', clearPaperclipActivationClick, false)

const paperclipShellApi = Object.freeze({
  mount: Object.freeze((input) => invokePaperclipShell('mount', input)),
  navigate: Object.freeze((input) => invokePaperclipShell('navigate', input)),
  setTheme: Object.freeze((input) => invokePaperclipShell('setTheme', input)),
  setLocale: Object.freeze((input) => invokePaperclipShell('setLocale', input)),
  dispose: Object.freeze((input) => invokePaperclipShell('dispose', input)),
  onHostIntent: Object.freeze((listener) => onPaperclipHostIntent(listener)),
  ackHostIntent: Object.freeze((input) => invokePaperclipShell('ackHostIntent', input)),
  redeemLaunchGrant: Object.freeze((input) => redeemPaperclipLaunchGrant(input))
})

contextBridge.exposeInMainWorld('githavePaperclipShell', paperclipShellApi)

function paperclipResourceMethod(key) {
  if (!Object.prototype.hasOwnProperty.call(HOST_RESOURCE_METHODS, key)) {
    failPaperclipSurface()
  }
  return HOST_RESOURCE_METHODS[key]
}

async function invokePaperclipResource(key, input) {
  const [method] = [paperclipResourceMethod(key)]
  if (method.resultSchemaId === null) failPaperclipSurface()
  const request = decodeHostResourceValue(method.requestSchemaId, input, method.maxRequestBytes)
  const result = await ipcRenderer.invoke(method.channel, request)
  return decodeHostResourceValue(method.resultSchemaId, result, method.maxResultBytes)
}

function onPaperclipTerminalEvent(input, listener) {
  if (typeof listener !== 'function') failPaperclipSurface()
  const method = paperclipResourceMethod('onTerminalEvent')
  const request = decodeHostResourceValue(method.requestSchemaId, input, method.maxRequestBytes)
  let expectedSequence = 1
  let subscribed = true

  const dispose = () => {
    if (!subscribed) return
    subscribed = false
    ipcRenderer.removeListener(method.channel, receive)
  }
  const closeInvalidSession = () => {
    void invokePaperclipResource('closeSession', request).catch(() => undefined)
  }
  const receive = (_event, value) => {
    if (!subscribed) return
    let event
    try {
      event = decodeHostResourceValue(method.eventSchemaId, value, method.maxEventBytes)
    } catch {
      dispose()
      closeInvalidSession()
      return
    }
    if (event.resourceSessionId !== request.resourceSessionId) return
    if (event.eventSequence !== expectedSequence) {
      dispose()
      closeInvalidSession()
      return
    }
    expectedSequence += 1
    listener(event)
    if (event.type === 'exit') dispose()
  }

  ipcRenderer.on(method.channel, receive)
  return Object.freeze(dispose)
}

const paperclipResourcesApi = Object.freeze({
  onTerminalEvent: Object.freeze((input, listener) => onPaperclipTerminalEvent(input, listener)),
  writeTerminal: Object.freeze((input) => invokePaperclipResource('writeTerminal', input)),
  resizeTerminal: Object.freeze((input) => invokePaperclipResource('resizeTerminal', input)),
  listFiles: Object.freeze((input) => invokePaperclipResource('listFiles', input)),
  readFileChunk: Object.freeze((input) => invokePaperclipResource('readFileChunk', input)),
  getReviewDocument: Object.freeze((input) => invokePaperclipResource('getReviewDocument', input)),
  closeSession: Object.freeze((input) => invokePaperclipResource('closeSession', input))
})

contextBridge.exposeInMainWorld('githavePaperclipResources', paperclipResourcesApi)

const { createAgentToolchainsApi } = require('./agentToolchains.js')
contextBridge.exposeInMainWorld('githaveAgentToolchains', createAgentToolchainsApi(ipcRenderer))

const { createAgentWorkflowsApi } = require('./agentWorkflows.js')
contextBridge.exposeInMainWorld('githaveAgentWorkflows', createAgentWorkflowsApi(ipcRenderer))

const { createProjectMemoryApi } = require('./projectMemory.js')
contextBridge.exposeInMainWorld('githaveProjectMemory', createProjectMemoryApi(ipcRenderer))

const { createAgentGraphsApi } = require('./agentGraphs')
contextBridge.exposeInMainWorld('githaveAgentGraphs', createAgentGraphsApi(ipcRenderer))

console.log('loaded preload/main.js!')
