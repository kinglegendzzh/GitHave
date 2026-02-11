# Electron 自动更新功能实现文档

本文档详细说明了如何在 GitHave 项目中实现 Electron 自动更新功能。

## 1. 功能概述

自动更新功能包含以下核心能力：
- **检查更新**：应用启动时或用户手动触发检查。
- **UI 提示**：在左侧边栏显示新版本提示（红点/版本号）。
- **更新详情**：弹窗展示新版本的版本号和更新日志（Release Notes）。
- **下载更新**：展示下载进度条。
- **安装更新**：下载完成后提示用户重启并安装。

## 2. 核心依赖

项目使用了 `electron-updater` 库来处理更新逻辑。
确认 `package.json` 中已安装该依赖：
```json
"dependencies": {
  "electron-updater": "^6.x.x"
}
```

## 3. 代码实现

### 3.1 主进程 (`src/main/index.js`)

主进程负责配置 `autoUpdater`，监听更新事件，并通过 IPC 与渲染进程通信。

**关键修改点：**
1. 引入 `electron-updater`。
2. 配置 `autoUpdater`（关闭自动下载，开启退出安装）。
3. 定义 IPC 处理函数：`check-update`, `start-download`, `quit-install`。
4. 监听更新事件：`checking-for-update`, `update-available`, `download-progress`, `update-downloaded`, `error`。
5. 在 `app.on('ready')` 中初始化更新逻辑。

```javascript
// src/main/index.js

const { autoUpdater } = require('electron-updater')

// ...

function handleUpdate() {
  const message = {
    error: '检查更新出错',
    checking: '正在检查更新...',
    updateAva: '检测到新版本',
    updateNotAva: '当前为最新版本',
  }

  autoUpdater.autoDownload = false // 手动下载
  autoUpdater.autoInstallOnAppQuit = true

  // 发送消息给渲染进程
  function sendUpdateMessage(data) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('message', data)
    }
  }

  autoUpdater.on('error', (error) => {
    sendUpdateMessage({ type: 'error', text: message.error, info: error })
  })
  autoUpdater.on('checking-for-update', () => {
    sendUpdateMessage({ type: 'checking', text: message.checking })
  })
  autoUpdater.on('update-available', (info) => {
    sendUpdateMessage({ type: 'updateAva', text: message.updateAva, info: info })
  })
  autoUpdater.on('update-not-available', (info) => {
    sendUpdateMessage({ type: 'updateNotAva', text: message.updateNotAva, info: info })
  })
  autoUpdater.on('download-progress', (progressObj) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('downloadProgress', progressObj)
    }
  })
  autoUpdater.on('update-downloaded', (info) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('isUpdateNow', info)
    }
  })

  ipcMain.handle('check-update', () => {
    if (app.isPackaged) {
      autoUpdater.checkForUpdates().catch(err => {
        console.error('Check for updates failed:', err)
      })
    } else {
      console.log('开发环境跳过更新检查')
    }
  })
  
  ipcMain.handle('start-download', () => {
    autoUpdater.downloadUpdate()
  })
  
  ipcMain.handle('quit-install', () => {
    autoUpdater.quitAndInstall()
  })
}

app.on('ready', async () => {
  // ...
  handleUpdate() // 初始化自动更新
  // ...
})
```

### 3.2 预加载脚本 (`src/preload/index.js`)

通过 `contextBridge` 将主进程的 IPC 接口安全地暴露给渲染进程。

```javascript
// src/preload/index.js

const api = {
  // ... 其他 API
  
  /* ─── 自动更新相关 ─── */
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  startDownload: () => ipcRenderer.invoke('start-download'),
  quitInstall: () => ipcRenderer.invoke('quit-install'),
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
```

### 3.3 渲染进程 (`src/renderer/src/components/MainLayout.vue`)

在侧边栏添加新版本提示，并实现更新弹窗。

**功能点：**
- 监听 `onUpdateMessage` 接收更新状态。
- 检测到 `updateAva` 时，显示侧边栏红点/提示。
- 点击提示打开弹窗，显示 `releaseNotes`。
- 点击“立即更新”调用 `startDownload`，监听 `onDownloadProgress` 更新进度条。
- 下载完成后，显示“重启并安装”按钮，调用 `quitInstall`。

```vue
<!-- 侧边栏菜单项 -->
<v-list-item v-if="updateAvailable" @click="showUpdateDialog = true">
  <v-tooltip activator="parent" location="end"> 新版本可用: {{ updateInfo?.version }} </v-tooltip>
  <template #prepend>
    <v-badge dot color="error">
      <v-icon color="primary">mdi-cloud-download</v-icon>
    </v-badge>
  </template>
</v-list-item>

<!-- 弹窗部分参考 MainLayout.vue 源码 -->
```

## 4. 发布与测试

1. **配置 `electron-builder.yml`**：确保配置了 `publish` 字段（如 GitHub release）。
2. **打包**：运行 `npm run build` 生成安装包。
3. **发布**：将生成的 `latest.yml` 和安装包上传到发布服务器（如 GitHub Releases）。
4. **测试**：
   - 安装旧版本应用。
   - 启动应用，观察控制台日志。
   - 确认是否收到更新提示，并能正常下载安装。

## 5. 常见问题

- **开发环境不检查更新**：`electron-updater` 默认只在打包后检查更新。开发环境可通过配置 `dev-app-update.yml` 模拟，或在代码中临时移除 `app.isPackaged` 判断。
- **签名问题**：在 macOS 上，自动更新需要代码签名。如果未签名，更新可能会失败。
- **网络问题**：如果无法连接 GitHub，需配置代理或检查网络。
