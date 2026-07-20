<template>
  <!-- 剪切板导入确认对话框 -->
  <v-dialog v-model="clipboardImportDialog" max-width="500px" persistent>
    <v-card>
      <v-card-title class="text-h6">
        <v-icon left color="primary">mdi-clipboard-text</v-icon>
        {{ $t('pages.clipboard.title') }}
      </v-card-title>
      <v-card-text>
        <div class="mb-4">
          <p class="text-body-1 mb-2">{{ $t('pages.clipboard.detected') }}</p>
          <v-chip
            color="primary"
            variant="outlined"
            class="mb-3"
            style="word-break: break-all; height: auto; white-space: normal"
          >
            {{ clipboardRepoUrl }}
          </v-chip>

          <!-- 网络连接检查提示 -->
          <v-alert
            type="info"
            variant="tonal"
            density="compact"
            class="mb-3"
            prepend-icon="mdi-information"
          >
            <div class="text-body-2">
              <strong>{{ $t('pages.clipboard.networkLabel') }}</strong>{{ $t('pages.clipboard.networkBody') }}
              <div class="mt-1">
                <v-btn
                  size="x-small"
                  variant="outlined"
                  color="primary"
                  prepend-icon="mdi-github"
                  :loading="isCheckingConnection"
                  @click="checkGitHubConnection"
                >
                  {{ $t('pages.clipboard.checkGithubBtn') }}
                </v-btn>
              </div>
            </div>
          </v-alert>
        </div>
        <div class="mb-3">
          <p class="text-body-1 mb-2"><strong>{{ $t('pages.clipboard.repoName') }}</strong>{{ clipboardRepoName }}</p>

          <!-- 目录选择选项 -->
          <div class="mb-3">
            <v-radio-group v-model="importMode" inline>
              <v-radio :label="$t('pages.clipboard.modeQuick')" value="quick"></v-radio>
              <v-radio :label="$t('pages.clipboard.modeCustom')" value="custom"></v-radio>
            </v-radio-group>
          </div>

          <!-- 默认路径显示 -->
          <div v-if="importMode === 'quick'" class="mb-2">
            <p class="text-body-2 text-grey-600">
              <strong>{{ $t('pages.clipboard.localPath') }}</strong> {{ getDefaultPathDisplay() }}/githave/{{
                clipboardRepoName
              }}
            </p>
          </div>

          <!-- 自定义目录选择 -->
          <div v-if="importMode === 'custom'" class="mb-2">
            <v-text-field
              v-model="customPath"
              :label="$t('pages.clipboard.chooseDir')"
              readonly
              variant="outlined"
              density="compact"
              append-inner-icon="mdi-folder-open"
              :placeholder="$t('pages.clipboard.clickToChoose')"
              @click:append-inner="selectDirectory"
              @click="selectDirectory"
            ></v-text-field>
            <p v-if="customPath" class="text-body-2 text-grey-600 mt-1">
              <strong>{{ $t('pages.clipboard.fullPath') }}</strong> {{ getCustomFullPathDisplay() }}
            </p>
          </div>
        </div>

        <v-alert type="info" variant="tonal" density="compact" class="mb-3">
          {{ $t('pages.clipboard.confirmImport', { mode: importMode === 'quick' ? $t('pages.clipboard.modeQuickLabel') : $t('pages.clipboard.modeCustomLabel') }) }}
        </v-alert>
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn
          color="grey"
          variant="text"
          size="small"
          class="text-caption"
          @click="cancelClipboardImport"
        >
          {{ $t('pages.clipboard.cancel') }}
        </v-btn>
        <v-btn
          color="primary"
          variant="elevated"
          size="small"
          class="text-caption"
          @click="confirmClipboardImport"
        >
          {{ $t('pages.clipboard.confirm') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 进度条对话框 -->
  <v-dialog v-model="progressDialog" max-width="450px" persistent>
    <v-card>
      <v-card-title class="text-h6">
        <v-icon left color="primary">mdi-download</v-icon>
        {{ $t('pages.clipboard.progressTitle') }}
      </v-card-title>
      <v-card-text>
        <div class="text-center mb-3">
          <p class="text-body-1 mb-2">{{ progressText }}</p>
          <v-progress-linear
            :model-value="progressValue"
            color="primary"
            height="8"
            rounded
          ></v-progress-linear>
          <p class="text-caption mt-2">{{ progressValue }}%</p>

          <!-- 网络速度显示 -->
          <div v-if="networkSpeed.show" class="mt-3 pa-2 bg-grey-lighten-5 rounded">
            <div class="d-flex justify-space-between align-center mb-1">
              <span class="text-caption text-grey-darken-1">
                <v-icon size="small" class="mr-1">mdi-download</v-icon>
                {{ $t('pages.clipboard.downloadSpeed') }}
              </span>
              <span class="text-caption font-weight-bold text-primary">
                {{ networkSpeed.downloadSpeedFormatted }}
              </span>
            </div>
            <div class="text-center mt-1">
              <span class="text-caption text-grey-darken-2">
                {{ $t('pages.clipboard.networkInterface', { name: networkSpeed.interface }) }}
              </span>
            </div>
          </div>
        </div>
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn
          color="grey"
          variant="text"
          size="small"
          class="text-caption"
          @click="hideProgressDialog"
        >
          <v-icon left size="small">mdi-eye-off</v-icon>
          {{ $t('pages.clipboard.hideBackground') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- Snackbar 提示 -->
  <v-snackbar v-model="snackbar.show" :color="snackbar.color" :timeout="3000" top>
    {{ snackbar.text }}
    <template #action="{ attrs }">
      <v-btn color="white" text v-bind="attrs" @click="snackbar.show = false">{{ $t('pages.clipboard.snackClose') }}</v-btn>
    </template>
  </v-snackbar>
</template>

<script setup>
import { ref, reactive, onMounted, onUnmounted, onActivated } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { createRepo } from '../service/api'

const { t } = useI18n()

/* ───── 路由 ───── */
const router = useRouter()

/* ───── 剪切板监听导入 ───── */
const clipboardImportDialog = ref(false)
const clipboardRepoUrl = ref('')
const clipboardRepoName = ref('')
const lastClipboardContent = ref('')
const clipboardCheckInterval = ref(null)

/* ───── 定时器健康检查 ───── */
const healthCheckInterval = ref(null)
const lastHealthCheckTime = ref(Date.now())

/* ───── 导入模式和路径选择 ───── */
const importMode = ref('quick') // 'quick' 或 'custom'
const customPath = ref('')

// localStorage 键名
const CANCELLED_URLS_KEY = 'githave_cancelled_clipboard_urls'

/* ───── 进度条 ───── */
const progressDialog = ref(false)
const progressValue = ref(0)
const progressText = ref(t('pages.clipboard.progReady'))
const progressInterval = ref(null)

/* ───── Snackbar ───── */
const snackbar = reactive({
  show: false,
  text: '',
  color: 'success'
})

/* ───── 网络速度监控 ───── */
const networkSpeed = reactive({
  show: false,
  downloadSpeed: 0,
  uploadSpeed: 0,
  downloadSpeedFormatted: '0 B/s',
  uploadSpeedFormatted: '0 B/s',
  interface: ''
})

/* ───── GitHub连接检查 ───── */
const isCheckingConnection = ref(false)

// 获取默认路径显示文本
const getDefaultPathDisplay = () => {
  if (window.electron.platform === 'win32') {
    return t('pages.clipboard.defaultPathWindows')
  } else {
    return t('pages.clipboard.defaultPathUnix')
  }
}

// 检测是否为GitHub链接
const isGitHubUrl = (text) => {
  if (!text || typeof text !== 'string') return false
  const githubPattern = /^https?:\/\/(www\.)?github\.com\/[\w.-]+\/[\w.-]+(?:\.git)?(?:\/)?$/i
  return githubPattern.test(text.trim())
}

// 从GitHub URL提取仓库名
const extractRepoNameFromGitHubUrl = (url) => {
  if (!url) return 'unknown'
  const match = url.match(/github\.com\/[\w.-]+\/([\w.-]+)(?:\.git)?(?:\/)?$/i)
  return match ? match[1].replace(/\.git$/, '') : 'unknown'
}

// 获取已取消的URL列表
const getCancelledUrls = () => {
  try {
    const stored = localStorage.getItem(CANCELLED_URLS_KEY)
    return stored ? JSON.parse(stored) : []
  } catch (error) {
    console.debug('读取已取消URL列表失败:', error)
    return []
  }
}

// 添加URL到已取消列表
const addCancelledUrl = (url) => {
  try {
    const cancelledUrls = getCancelledUrls()
    if (!cancelledUrls.includes(url)) {
      cancelledUrls.push(url)
      // 只保留最近的1个URL，避免localStorage过大
      if (cancelledUrls.length > 1) {
        cancelledUrls.splice(0, cancelledUrls.length - 1)
      }
      localStorage.setItem(CANCELLED_URLS_KEY, JSON.stringify(cancelledUrls))
    }
  } catch (error) {
    console.debug('保存已取消URL失败:', error)
  }
}

// 检查URL是否已被取消过
const isUrlCancelled = (url) => {
  const cancelledUrls = getCancelledUrls()
  return cancelledUrls.includes(url)
}

// 检查剪切板内容
const checkClipboard = async () => {
  try {
    const onboardingCompleted = localStorage.getItem('onboarding_completed')
    if (!onboardingCompleted) return
    const clipboardText = await navigator.clipboard.readText()
    if (clipboardText && clipboardText !== lastClipboardContent.value) {
      // 剪切板内容发生变化
      console.debug('剪切板内容发生变化:', clipboardText)
      lastClipboardContent.value = clipboardText

      if (isGitHubUrl(clipboardText)) {
        const trimmedUrl = clipboardText.trim()
        // 检查该URL是否已被取消过
        if (!isUrlCancelled(trimmedUrl)) {
          // 检查该URL是否已经导入过
          try {
            // const response = await listRepos()
            // if (response.status === 200) {
            //   const existingRepo = response.data.find(repo => repo.repo_url === trimmedUrl)
            //   if (existingRepo) {
            //     console.debug('仓库已存在，跳过检测:', trimmedUrl)
            //     return
            //   }
            // }
          } catch (error) {
            console.debug('获取仓库列表失败:', error)
            // 如果获取仓库列表失败，继续显示导入对话框
          }

          clipboardRepoUrl.value = trimmedUrl
          clipboardRepoName.value = extractRepoNameFromGitHubUrl(clipboardText)
          clipboardImportDialog.value = true
        }
      }
    }
  } catch (error) {
    // 忽略剪切板访问错误（可能是权限问题）
    console.debug('剪切板访问失败:', error)
  }
}

// 启动剪切板监听
const startClipboardMonitoring = () => {
  // 如果已经有定时器在运行，先清理
  if (clipboardCheckInterval.value) {
    clearInterval(clipboardCheckInterval.value)
  }
  // 每2秒检查一次剪切板
  clipboardCheckInterval.value = setInterval(checkClipboard, 2000)
  console.log('剪切板监听已启动')

  // 将定时器ID存储到全局，用于状态检查
  window.githaveClipboardInterval = clipboardCheckInterval.value
  
  // 启动健康检查
  startHealthCheck()
}

// 停止剪切板监听
const stopClipboardMonitoring = () => {
  if (clipboardCheckInterval.value) {
    clearInterval(clipboardCheckInterval.value)
    clipboardCheckInterval.value = null
    console.log('剪切板监听已停止')
  }
  // 清理全局引用
  if (window.githaveClipboardInterval) {
    clearInterval(window.githaveClipboardInterval)
    window.githaveClipboardInterval = null
  }
  
  // 停止健康检查
  stopHealthCheck()
}

// 启动定时器健康检查
const startHealthCheck = () => {
  // 清理之前的健康检查定时器
  if (healthCheckInterval.value) {
    clearInterval(healthCheckInterval.value)
  }
  
  // 每5秒检查一次定时器健康状态
  healthCheckInterval.value = setInterval(() => {
    const now = Date.now()
    
    // 检查剪切板监听定时器是否还在运行
    const isClipboardIntervalActive = clipboardCheckInterval.value !== null
    const isGlobalIntervalActive = window.githaveClipboardInterval !== null
    
    // 如果定时器被异常清理，重新启动
    if (!isClipboardIntervalActive || !isGlobalIntervalActive) {
      console.warn('检测到剪切板监听定时器被异常清理，正在重新启动...')
      
      // 重新启动剪切板监听
      if (clipboardCheckInterval.value) {
        clearInterval(clipboardCheckInterval.value)
      }
      if (window.githaveClipboardInterval) {
        clearInterval(window.githaveClipboardInterval)
      }
      
      // 重新启动监听（不包括健康检查，避免递归）
      clipboardCheckInterval.value = setInterval(checkClipboard, 2000)
      window.githaveClipboardInterval = clipboardCheckInterval.value
      
      console.log('剪切板监听定时器已重新启动')
    }
    
    // 更新最后检查时间
    lastHealthCheckTime.value = now
    
    // 输出健康状态日志（每分钟输出一次，避免日志过多）
    if (now % 60000 < 5000) {
      console.debug('剪切板监听健康检查:', {
        clipboardInterval: isClipboardIntervalActive,
        globalInterval: isGlobalIntervalActive,
        lastCheck: new Date(lastHealthCheckTime.value).toLocaleTimeString()
      })
    }
  }, 5000) // 每5秒检查一次
  
  console.log('剪切板监听健康检查已启动')
}

// 停止定时器健康检查
const stopHealthCheck = () => {
  if (healthCheckInterval.value) {
    clearInterval(healthCheckInterval.value)
    healthCheckInterval.value = null
    console.log('剪切板监听健康检查已停止')
  }
}

// 检查GitHub连接状态
const checkGitHubConnection = async () => {
  isCheckingConnection.value = true
  try {
    const proxyResult = await window.electron.getProxyConfig()
    if (proxyResult.success && proxyResult.test) {
      if (proxyResult.test.success) {
        snackbar.text = t('pages.clipboard.snackGithubOk')
        snackbar.color = 'success'
      } else {
        snackbar.text = t('pages.clipboard.snackGithubFail')
        snackbar.color = 'warning'
      }
    } else {
      snackbar.text = t('pages.clipboard.snackCheckFail')
      snackbar.color = 'warning'
    }
  } catch (error) {
    console.warn('检查GitHub连接状态失败:', error)
    snackbar.text = t('pages.clipboard.snackCheckGithubError')
    snackbar.color = 'error'
  } finally {
    isCheckingConnection.value = false
    snackbar.show = true
  }
}

// 启动网络监控
const startNetworkMonitoring = async () => {
  try {
    // 启动网络监控
    await window.electron.startNetworkMonitor()

    // 显示网络速度区域
    networkSpeed.show = true

    // 监听网络速度更新
    window.electron.onNetworkSpeedUpdate((data) => {
      networkSpeed.downloadSpeed = data.downloadSpeed
      networkSpeed.uploadSpeed = data.uploadSpeed
      networkSpeed.downloadSpeedFormatted = data.downloadSpeedFormatted
      networkSpeed.uploadSpeedFormatted = data.uploadSpeedFormatted
      networkSpeed.interface = data.interface
    })
  } catch (error) {
    console.error('启动网络监控失败:', error)
  }
}

// 停止网络监控
const stopNetworkMonitoring = async () => {
  try {
    await window.electron.stopNetworkMonitor()
    window.electron.removeNetworkSpeedListener()
    networkSpeed.show = false
    // 重置网络速度数据
    networkSpeed.downloadSpeed = 0
    networkSpeed.uploadSpeed = 0
    networkSpeed.downloadSpeedFormatted = '0 B/s'
    networkSpeed.uploadSpeedFormatted = '0 B/s'
    networkSpeed.interface = ''
  } catch (error) {
    console.error('停止网络监控失败:', error)
  }
}

// 启动进度模拟
const startProgressSimulation = async () => {
  progressDialog.value = true
  progressValue.value = 0
  progressText.value = t('pages.clipboard.progCloning')

  // 启动网络监控
  await startNetworkMonitoring()

  // 清理之前的定时器
  if (progressInterval.value) {
    clearInterval(progressInterval.value)
  }

  progressInterval.value = setInterval(() => {
    if (progressValue.value < 90) {
      progressValue.value += Math.random() * 10
      if (progressValue.value > 30 && progressValue.value < 60) {
        progressText.value = t('pages.clipboard.progDownloading')
      } else if (progressValue.value >= 60) {
        progressText.value = t('pages.clipboard.progProcessing')
      }
    }
  }, 500)
}

// 完成进度
const completeProgress = async (success = true) => {
  if (progressInterval.value) {
    clearInterval(progressInterval.value)
    progressInterval.value = null
  }

  // 停止网络监控
  await stopNetworkMonitoring()

  progressValue.value = 100
  progressText.value = success ? t('pages.clipboard.progDone') : t('pages.clipboard.progFailed')

  setTimeout(() => {
    progressDialog.value = false
    progressValue.value = 0
    progressText.value = t('pages.clipboard.progReady')
  }, 1000)
}

// 隐藏进度对话框（后台继续运行）
const hideProgressDialog = () => {
  progressDialog.value = false
  showSnackbar(t('pages.clipboard.snackBackground'), 'info')
}

// 显示提示信息
const showSnackbar = (text, color = 'success') => {
  snackbar.text = text
  snackbar.color = color
  snackbar.show = true
}

const getSafeRepoFolderName = () => {
  const rawName = (clipboardRepoName.value || '').trim()
  if (!rawName) return 'unknown'
  const safeName = rawName.replace(/\./g, '').replace(/\.git$/, '')
  return safeName || rawName
}

const getCustomFullPathDisplay = () => {
  if (!customPath.value) return ''
  const repoFolderName = getSafeRepoFolderName()
  const path = window.electron?.path
  const joinFn = path?.join
  const baseNameFn = path?.basename
  const baseName = typeof baseNameFn === 'function' ? baseNameFn(customPath.value) : ''
  if (baseName && (baseName === repoFolderName || baseName === clipboardRepoName.value)) {
    return customPath.value
  }
  return typeof joinFn === 'function'
    ? joinFn(customPath.value, clipboardRepoName.value)
    : `${customPath.value}/${clipboardRepoName.value}`
}

// 选择目录
const selectDirectory = async () => {
  try {
    const result = await window.electron.invoke('dialog:openDirectory', {
      defaultPath: customPath.value,
      properties: ['openDirectory']
    })

    if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
      const selectedPath = result.filePaths[0]
      const fs = await window.electron.fs
      const path = await window.electron.path
      const repoFolderName = getSafeRepoFolderName()
      const selectedBaseName = path.basename(selectedPath)

      console.info('[ClipboardRepoImporter] 选择目录', {
        selectedPath,
        selectedBaseName,
        repoFolderName
      })

      if (selectedBaseName === repoFolderName) {
        customPath.value = selectedPath
        showSnackbar(t('pages.clipboard.snackUsingRepoDir'), 'info')
        return
      }

      // 判断选中文件夹是否为空
      const folderContent = fs.readdirSync(selectedPath)
      if (folderContent.length === 0) {
        customPath.value = selectedPath
        showSnackbar(t('pages.clipboard.snackEmptyFolder'), 'info')
      } else {
        // 文件夹不为空，自动创建子文件夹，去掉名称里的所有点和.git后缀
        const newFolderPath = path.join(selectedPath, repoFolderName)
        if (!fs.existsSync(newFolderPath)) {
          fs.mkdirSync(newFolderPath)
          showSnackbar(t('pages.clipboard.snackCreatedFolder', { path: newFolderPath }), 'info')
        } else {
          showSnackbar(t('pages.clipboard.snackUsingExisting', { path: newFolderPath }), 'info')
        }
        customPath.value = newFolderPath
      }
    }
  } catch (error) {
    console.error('选择目录失败:', error)
    showSnackbar(t('pages.clipboard.snackChooseDirFail'), 'error')
  }
}

// 确认从剪切板导入仓库
const confirmClipboardImport = async () => {
  if (!clipboardRepoUrl.value) return

  // 检查自定义模式下是否选择了目录
  if (importMode.value === 'custom' && !customPath.value) {
    showSnackbar(t('pages.clipboard.snackPickDirFirst'), 'warning')
    return
  }

  // 检查目标目录是否为空
  try {
    let checkPath
    if (importMode.value === 'quick') {
      let baseDir
      if (window.electron.platform === 'win32') {
        baseDir = await window.electron.getDocumentsPath()
      } else {
        baseDir = await window.electron.homeDir
      }
      checkPath = window.electron.path.join(baseDir, 'githave', clipboardRepoName.value)
    } else {
      const repoFolderName = getSafeRepoFolderName()
      const baseName = window.electron.path.basename(customPath.value)
      if (baseName === repoFolderName || baseName === clipboardRepoName.value) {
        checkPath = customPath.value
      } else {
        checkPath = window.electron.path.join(customPath.value, clipboardRepoName.value)
      }
    }

    const exists = await window.electron.checkPathExists(checkPath)
    if (exists) {
      const files = await window.electron.fs.promises.readdir(checkPath)
      const validFiles = files.filter(
        (f) => f !== '.DS_Store' && f !== 'Thumbs.db' && f !== '.git' && f !== '.vscode'
      )
      if (validFiles.length > 0) {
        showSnackbar(t('pages.clipboard.snackTargetNotEmpty'), 'error')
        await window.electron.shell.openPath(checkPath)
        return
      }
    }
  } catch (error) {
    console.error('检查目录状态失败:', error)
  }

  // 关闭确认对话框
  clipboardImportDialog.value = false

  // 显示进度条
  startProgressSimulation()

  try {
    // 根据导入模式确定本地路径
    let localPath
    if (importMode.value === 'quick') {
      // 快速导入：根据系统类型使用不同的默认路径
      let baseDir
      if (window.electron.platform === 'win32') {
        // Windows系统使用Documents目录
        baseDir = await window.electron.getDocumentsPath()
      } else {
        // macOS和Linux使用用户主目录
        baseDir = await window.electron.homeDir
      }
      localPath = window.electron.path.join(baseDir, 'githave', clipboardRepoName.value)
    } else {
      // 自定义目录：使用用户选择的路径
      const repoFolderName = getSafeRepoFolderName()
      const baseName = window.electron.path.basename(customPath.value)
      if (baseName === repoFolderName || baseName === clipboardRepoName.value) {
        localPath = customPath.value
      } else {
        localPath = window.electron.path.join(customPath.value, clipboardRepoName.value)
      }
    }

    console.info('[ClipboardRepoImporter] 开始导入仓库', {
      importMode: importMode.value,
      repoName: clipboardRepoName.value,
      localPath
    })

    await createRepo({
      name: clipboardRepoName.value,
      repo_url: clipboardRepoUrl.value,
      branch: 'master', // 默认分支
      local_path: localPath,
      username: '',
      password: '',
      desc: t('pages.clipboard.autoImportDesc', { name: clipboardRepoName.value }),
      pull: true // 克隆后立即拉取
    })

    await completeProgress(true)
    showSnackbar(t('pages.clipboard.snackImportOk', { name: clipboardRepoName.value }), 'success')

    // 发出导入成功事件，通知其他组件刷新
    window.dispatchEvent(
      new CustomEvent('repo-imported', {
        detail: { repoName: clipboardRepoName.value }
      })
    )

    // 延迟跳转到仓库身份证界面，让用户看到成功提示
    setTimeout(() => {
      router.push('/repo')
    }, 1500)
  } catch (err) {
    console.error('从剪切板导入仓库失败:', err)
    await completeProgress(false)
    const errorMsg = err.response?.data || err.message || t('pages.clipboard.snackImportFail')
    showSnackbar(errorMsg, 'error')
  }
}

// 取消剪切板导入
const cancelClipboardImport = () => {
  // 将当前URL添加到已取消列表
  if (clipboardRepoUrl.value) {
    addCancelledUrl(clipboardRepoUrl.value)
  }

  clipboardImportDialog.value = false
  clipboardRepoUrl.value = ''
  clipboardRepoName.value = ''
  // 重置导入模式和自定义路径
  importMode.value = 'quick'
  customPath.value = ''
}

// 组件挂载时启动监听
onMounted(() => {
  console.log('ClipboardRepoImporter 组件挂载，启动剪切板监听')
  startClipboardMonitoring()
})

// 组件激活时重新启动监听（防止在标签页操作中被意外停止）
onActivated(() => {
  console.log('ClipboardRepoImporter 组件激活，检查剪切板监听状态')
  if (!clipboardCheckInterval.value) {
    console.log('剪切板监听未运行，重新启动')
    startClipboardMonitoring()
  }
})

// 全局剪切板监听恢复机制
const restoreClipboardMonitoring = () => {
  console.log('尝试恢复剪切板监听...')
  
  // 清理可能存在的无效定时器
  if (window.githaveClipboardInterval) {
    try {
      clearInterval(window.githaveClipboardInterval)
    } catch (e) {
      console.warn('清理全局定时器时出错:', e)
    }
    window.githaveClipboardInterval = null
  }
  
  if (clipboardCheckInterval.value) {
    try {
      clearInterval(clipboardCheckInterval.value)
    } catch (e) {
      console.warn('清理本地定时器时出错:', e)
    }
    clipboardCheckInterval.value = null
  }
  
  // 停止旧的健康检查
  stopHealthCheck()
  
  // 重新启动监听
  startClipboardMonitoring()
  console.log('剪切板监听已恢复')
}

// 监听全局事件，用于恢复剪切板监听
window.addEventListener('githave:restore-clipboard', restoreClipboardMonitoring)

// 组件卸载时停止监听
onUnmounted(async () => {
  console.log('ClipboardRepoImporter 组件卸载')
  
  // 停止剪切板监听
  stopClipboardMonitoring()
  
  // 清理全局事件监听器
  window.removeEventListener('githave:restore-clipboard', restoreClipboardMonitoring)
  
  // 清理全局定时器引用
  if (window.githaveClipboardInterval) {
    clearInterval(window.githaveClipboardInterval)
    window.githaveClipboardInterval = null
  }
  
  if (progressInterval.value) {
    clearInterval(progressInterval.value)
    progressInterval.value = null
  }
  // 停止网络监控
  await stopNetworkMonitoring()
})
</script>

<style scoped>
/* 组件样式 */
</style>
