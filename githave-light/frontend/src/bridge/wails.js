/**
 * Wails Bridge - Abstraction layer for Wails backend calls.
 *
 * This module provides a unified API that mirrors the Electron preload bridge
 * (window.electron.*), making it easy to migrate frontend code from Electron
 * to Wails by simply swapping the import source.
 *
 * Usage in Vue components:
 *   import { bridge } from '@/bridge/wails'
 *   const platform = await bridge.system.getPlatform()
 */

import {
  SystemService,
  FileService,
  ConfigService,
  ProcessService,
  GitService,
  TerminalService,
  ProxyService,
  WindowService,
  NetworkService,
  ArchiveService,
  UtilService,
  GoServiceManager,
} from '../../bindings/github.com/kinglegendzzh/githave-light/services'

/**
 * Bridge API - Drop-in replacement for window.electron
 *
 * Maps Electron's preload API names to Wails service calls,
 * enabling incremental migration of frontend components.
 */
export const bridge = {
  // === System APIs (replaces window.electron.platform, homeDir, etc.) ===
  system: {
    getPlatform: () => SystemService.GetPlatform(),
    getArch: () => SystemService.GetArch(),
    getHomeDir: () => SystemService.GetHomeDir(),
    getTmpDir: () => SystemService.GetTmpDir(),
    getUserDataPath: () => SystemService.GetUserDataPath(),
    getDocumentsPath: () => SystemService.GetDocumentsPath(),
    getExecutablePath: () => SystemService.GetExecutablePath(),
    getResourcePath: (path) => SystemService.GetResourcePath(path),
    checkPathExists: (path) => SystemService.CheckPathExists(path),
  },

  // === File Operations (replaces window.electron.readFile, saveFile, etc.) ===
  file: {
    readDirectory: (dir) => FileService.ReadDirectory(dir),
    readFile: (path) => FileService.ReadFile(path),
    readFileBinary: (path) => FileService.ReadFileBinary(path),
    saveFile: (path, data) => FileService.SaveFile(path, data),
    createDirectory: (dir) => FileService.CreateDirectory(dir),
    deleteFile: (path) => FileService.DeleteFile(path),
    copyFile: (src, dst) => FileService.CopyFile(src, dst),
    moveFile: (src, dst) => FileService.MoveFile(src, dst),
    getFileStats: (path) => FileService.GetFileStats(path),
  },

  // === Configuration (replaces window.electron.readConfig, writeConfig) ===
  config: {
    readConfig: (path) => ConfigService.ReadConfig(path),
    writeConfig: (path, data) => ConfigService.WriteConfig(path, data),
    readConfigRaw: (path) => ConfigService.ReadConfigRaw(path),
    writeConfigRaw: (path, content) => ConfigService.WriteConfigRaw(path, content),
    getConfigPath: (type_) => ConfigService.GetConfigPath(type_),
  },

  // === Process Management (replaces window.electron.startApp, stopBot, etc.) ===
  process: {
    startProcess: (name, binary, args) => ProcessService.StartProcess(name, binary, args),
    stopProcess: (name) => ProcessService.StopProcess(name),
    getProcessStatus: (name) => ProcessService.GetProcessStatus(name),
    stopAll: () => ProcessService.StopAll(),
    executeCommand: (cmd) => ProcessService.ExecuteCommand(cmd),
  },

  // === Git Operations (replaces window.electron.gitCommand, checkGitIPC) ===
  git: {
    checkGitInstalled: () => GitService.CheckGitInstalled(),
    runGitCommand: (dir, args) => GitService.RunGitCommand(dir, args),
    cloneRepository: (url, dir, branch) => GitService.CloneRepository(url, dir, branch),
    getRepoInfo: (path) => GitService.GetRepoInfo(path),
    checkDependencies: () => GitService.CheckDependencies(),
    checkOllama: () => GitService.CheckOllama(),
    listOllamaModels: () => GitService.ListOllamaModels(),
  },

  // === Terminal (replaces window.electron.terminalInit, terminalWrite) ===
  terminal: {
    init: (options) => TerminalService.Init(options),
    read: (id) => TerminalService.Read(id),
    write: (id, data) => TerminalService.Write(id, data),
    resize: (id, cols, rows) => TerminalService.Resize(id, cols, rows),
    isAlive: (id) => TerminalService.IsAlive(id),
    destroy: (id) => TerminalService.Destroy(id),
    destroyAll: () => TerminalService.DestroyAll(),
    getShellPath: () => TerminalService.GetShellPath(),
  },

  // === Proxy (replaces window.electron.getProxyConfig, setProxy) ===
  proxy: {
    getConfig: () => ProxyService.GetProxyConfig(),
    detect: () => ProxyService.DetectProxy(),
    set: (http, https) => ProxyService.SetProxy(http, https),
    clear: () => ProxyService.ClearProxy(),
  },

  // === Window & Shell (replaces window.electron.openNewWindow, showItemInFolder) ===
  window: {
    openInBrowser: (url) => WindowService.OpenInBrowser(url),
    showItemInFolder: (path) => WindowService.ShowItemInFolder(path),
    openDirectory: (dir) => WindowService.OpenDirectory(dir),
    getSeparator: () => WindowService.GetSeparator(),
    normalizePath: (p) => WindowService.NormalizePath(p),
  },

  // === Network Monitoring (replaces window.electron.getNetworkSpeed, etc.) ===
  network: {
    getSpeed: () => NetworkService.GetNetworkSpeed(),
    startMonitor: (interval) => NetworkService.StartMonitor(interval || 3000),
    stopMonitor: () => NetworkService.StopMonitor(),
    getLastSpeed: () => NetworkService.GetLastSpeed(),
    isMonitorRunning: () => NetworkService.IsMonitorRunning(),
  },

  // === Archive Operations (replaces window.electron.zipFiles, unzipFile, etc.) ===
  archive: {
    zipFiles: (dir, output) => ArchiveService.ZipFiles(dir, output),
    unzipFile: (zip, output) => ArchiveService.UnzipFile(zip, output),
    tarGzFiles: (dir, output) => ArchiveService.TarGzFiles(dir, output),
    untarGzFile: (tar, output) => ArchiveService.UntarGzFile(tar, output),
  },

  // === Utility (replaces window.electron misc APIs) ===
  util: {
    isTextFile: (path) => UtilService.IsTextFile(path),
    checkPython: () => UtilService.CheckPython(),
    checkBrewInstalled: () => UtilService.CheckBrewInstalled(),
    installPackage: (name) => UtilService.InstallPackage(name),
    getStaticFileList: (dir, sub, isDir) => UtilService.GetStaticFileList(dir, sub, isDir),
    checkMemoryFlashStatus: (path) => UtilService.CheckMemoryFlashStatus(path),
    listOllamaModels: () => UtilService.ListOllamaModels(),
    checkModelInstalled: (model) => UtilService.CheckModelInstalled(model),
    removeModel: (model) => UtilService.RemoveModel(model),
    checkURL: (url) => UtilService.CheckURL(url),
  },

  // === Go Service Manager (replaces window.electron.startApp/stopBot/startFmHttp) ===
  goService: {
    start: (name, configPath) => GoServiceManager.StartService(name, configPath),
    stop: (name) => GoServiceManager.StopService(name),
    getStatus: (name) => GoServiceManager.GetStatus(name),
    getAllStatus: () => GoServiceManager.GetAllStatus(),
    getLogs: (name, clear) => GoServiceManager.GetLogs(name, clear !== false),
    checkHealth: (name) => GoServiceManager.CheckHealth(name),
    stopAll: () => GoServiceManager.StopAll(),
    getConfigs: () => GoServiceManager.GetServiceConfigs(),
  },
}

export default bridge
