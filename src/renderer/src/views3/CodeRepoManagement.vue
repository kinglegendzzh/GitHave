<template>
  <v-container fluid>
    <!-- 顶部工具栏 -->
    <v-toolbar outlined class="pt-2">
      <v-toolbar-title>
        <!-- <v-icon>mdi-github</v-icon> -->
        <v-btn class="ml-2" color="pink" variant="elevated" @click="jumpToFm">{{ $t('repo.toolbar.jumpToFm') }}</v-btn>
      </v-toolbar-title>

      <!-- 左侧按钮组 -->
      <div class="d-flex align-center ml-4"></div>

      <v-spacer></v-spacer>

      <!-- 中间搜索框 -->
      <div class="d-flex align-center mx-4" style="min-width: 300px; max-width: 400px">
        <v-text-field
          v-model="searchQuery"
          :placeholder="placeholder"
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          hide-details
          clearable
          class="search-field"
          @input="handleSearch"
          @click:clear="clearSearch"
        >
          <template #append-inner>
            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-icon v-bind="props" size="small" class="ml-1">mdi-help-circle-outline</v-icon>
              </template>
              <span>{{ $t('repo.toolbar.searchTip') }}</span>
            </v-tooltip>
          </template>
        </v-text-field>
      </div>

      <v-spacer></v-spacer>

      <!-- 右侧按钮组 -->
      <div class="d-flex align-center">
        <!-- 快速导入 -->
        <v-tooltip bottom>
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              size="small"
              class="mr-2"
              variant="outlined"
              @click="openImportDialog"
            >
              <v-icon>mdi-download</v-icon>
              <span>{{ $t('repo.toolbar.importGithubBtn') }}</span>
            </v-btn>
          </template>
          <span>{{ $t('repo.toolbar.importGithubTooltip') }}</span>
        </v-tooltip>
        <!-- 本地导入 -->
        <v-tooltip bottom>
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              size="small"
              class="mr-2"
              variant="outlined"
              @click="openLocalImportDialog"
            >
              <v-icon>mdi-folder-open</v-icon>
              <span>{{ $t('repo.toolbar.localImportBtn') }}</span>
            </v-btn>
          </template>
          <span>{{ $t('repo.toolbar.localImportTooltip') }}</span>
        </v-tooltip>
        <v-tooltip bottom>
          <template #activator="{ props }">
            <v-btn v-bind="props" size="small" class="mr-2" variant="outlined" @click="fetchRepos">
              <v-icon>mdi-refresh</v-icon>
            </v-btn>
          </template>
          <span>{{ $t('repo.toolbar.refresh') }}</span>
        </v-tooltip>
        <v-tooltip bottom>
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              size="small"
              class="mr-2"
              variant="outlined"
              @click="openNewRepoDialog"
            >
              <v-icon>mdi-plus</v-icon>
            </v-btn>
          </template>
          <span>{{ $t('repo.toolbar.addRepo') }}</span>
        </v-tooltip>
      </div>
    </v-toolbar>

    <!-- 剪切板监听提示横幅 -->
    <v-alert type="info" variant="tonal" class="mt-4 mx-4" border="start" prominent closable>
      <template #prepend>
        <v-icon size="large">mdi-clipboard-text-outline</v-icon>
      </template>
      <div class="d-flex align-center">
        <div class="flex-grow-1">
          <div class="text-h6 mb-1">
            <v-icon class="mr-2">mdi-magic-staff</v-icon>
            {{ $t('repo.clipboardBanner.head') }}
          </div>
          <div class="text-body-2">
            {{ $t('repo.clipboardBanner.body') }}
          </div>
        </div>
        <!-- <v-btn
          color="primary"
          variant="outlined"
          size="small"
          class="ml-4"
          @click="openImportDialog"
        >
          <v-icon start>mdi-download</v-icon>
          手动导入
        </v-btn> -->
      </div>
    </v-alert>

    <!-- 卡片式仓库列表 -->
    <v-row class="mt-4 mr-4" justify="center">
      <v-col v-for="repo in filteredRepos" :key="repo.id" cols="12" sm="6" md="6" lg="5">
        <v-card class="id-card" elevation="2" style="display: block">
          <div class="id-card-header">
            <span class="id-card-title">{{ $t('repo.card.title') }}</span>
            <span class="id-card-subtitle">CODE REPOSITORY ID CARD</span>
          </div>
          <div class="id-card-content">
            <div class="id-card-left">
              <div class="avatar-icon" v-html="getAvatarIcon(repo.id)"></div>
              <div class="repo-name">{{ omit(repo.name, 20) }}</div>
            </div>
            <div class="id-card-right">
              <div class="info-item">
                <span class="label">{{ $t('repo.card.url') }}</span>
                <span class="value">{{ omit(repo.repo_url, 20) }}</span>
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.card.localPath') }}</span>
                <span class="value">{{ omit(repo.local_path, 20) }}</span>
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.card.desc') }}</span>
                <span class="value ellipsis">{{ omit(repo.desc, 14) }}</span>
              </div>
            </div>
          </div>
          <div class="id-card-footer">
            <div class="id-number">{{ $t('repo.card.repoId', { id: repo.id }) }}</div>
            <div class="action-buttons">
              <v-btn
                size="small"
                class="mr-0"
                color="primary"
                variant="tonal"
                @click="previewRepo(repo)"
              >
                <v-icon start size="small">mdi-eye</v-icon>
                {{ $t('repo.card.preview') }}
              </v-btn>
              <v-tooltip :text="$t('repo.card.edit')">
                <template #activator="{ props }">
                  <v-btn
                    v-bind="props"
                    size="small"
                    class="mr-0"
                    color="grey-darken-1"
                    variant="text"
                    @click="viewRepo(repo)"
                  >
                    <v-icon size="small">mdi-pencil</v-icon>
                  </v-btn>
                </template>
              </v-tooltip>
              <v-tooltip :text="$t('repo.card.del')">
                <template #activator="{ props }">
                  <v-btn
                    v-bind="props"
                    size="small"
                    class="mr-0"
                    color="error"
                    variant="text"
                    @click="deleteRepoo(repo)"
                  >
                    <v-icon size="small">mdi-delete</v-icon>
                  </v-btn>
                </template>
              </v-tooltip>
            </div>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- 弹出对话框：用于新增或编辑仓库 -->
    <v-dialog v-model="dialog" max-width="550" scrollable persistent>
      <v-card class="id-card-edit" elevation="2">
        <div class="id-card-header">
          <span class="id-card-title">{{ selectedRepo ? $t('repo.editDialog.titleEdit') : $t('repo.editDialog.titleNew') }}</span>
          <span class="id-card-subtitle">CODE REPOSITORY ID CARD</span>
        </div>
        <div class="id-card-content">
          <div class="id-card-left">
            <div
              class="avatar-icon"
              v-html="getAvatarIcon(selectedRepo ? selectedRepo.id : 'new')"
            ></div>
            <div class="repo-name">{{ repoForm.name || $t('repo.editDialog.newRepoFallback') }}</div>
          </div>
          <div class="id-card-right edit-form-content">
            <v-form ref="form" v-model="formValid" class="edit-form">
              <div class="info-item">
                <span class="label">{{ $t('repo.editDialog.name') }}</span>
                <v-text-field
                  v-model="repoForm.name"
                  required
                  :disabled="selectedRepo !== null"
                  density="compact"
                  variant="outlined"
                  bg-color="rgba(255,255,255,0.7)"
                  hide-details
                  class="custom-field"
                />
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.editDialog.url') }}</span>
                <v-text-field
                  v-model="repoForm.repo_url"
                  required
                  :rules="gitUrlRules"
                  density="compact"
                  variant="outlined"
                  bg-color="rgba(255,255,255,0.7)"
                  hide-details
                  class="custom-field"
                />
              </div>
              <div class="info-item">
                <div v-if="selectedRepo === null">
                  <span class="label">{{ $t('repo.editDialog.branch') }}</span>
                  <v-text-field
                    v-model="repoForm.branch"
                    required
                    density="compact"
                    variant="outlined"
                    bg-color="rgba(255,255,255,0.7)"
                    hide-details
                    class="custom-field"
                  />
                </div>
                <div v-else>
                  <v-select
                    v-model="repoForm.branch"
                    :items="branchOptions"
                    :label="$t('repo.editDialog.branch')"
                    density="compact"
                    variant="outlined"
                    bg-color="rgba(255,255,255,0.7)"
                    hide-details
                    class="custom-field"
                  />
                </div>
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.editDialog.localPath') }}</span>
                <v-text-field
                  v-model="repoForm.local_path"
                  required
                  :disabled="selectedRepo !== null"
                  density="compact"
                  variant="outlined"
                  bg-color="rgba(255,255,255,0.7)"
                  hide-details
                  class="custom-field"
                  append-inner-icon="mdi-folder"
                  @click:append-inner="handleLocalPathClick"
                />
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.editDialog.username') }}</span>
                <v-text-field
                  v-model="repoForm.username"
                  density="compact"
                  variant="outlined"
                  bg-color="rgba(255,255,255,0.7)"
                  hide-details
                  class="custom-field"
                />
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.editDialog.password') }}</span>
                <v-text-field
                  v-model="repoForm.password"
                  type="password"
                  density="compact"
                  variant="outlined"
                  bg-color="rgba(255,255,255,0.7)"
                  hide-details
                  class="custom-field"
                />
              </div>
              <div class="info-item">
                <span class="label">{{ $t('repo.editDialog.description') }}</span>
                <v-textarea
                  v-model="repoForm.desc"
                  density="compact"
                  variant="outlined"
                  bg-color="rgba(255,255,255,0.7)"
                  hide-details
                  rows="2"
                  :placeholder="$t('repo.editDialog.descPlaceholder')"
                  class="custom-field"
                />
              </div>
            </v-form>
          </div>
        </div>
        <div class="id-card-footer">
          <div class="id-number">{{ selectedRepo ? $t('repo.editDialog.modeEdit') : $t('repo.editDialog.modeNew') }}</div>
          <div class="action-buttons">
            <v-btn
              size="small"
              class="mr-0"
              color="success"
              variant="tonal"
              @click="openLocalPath(repoForm)"
            >
              <v-icon start size="small">mdi-folder-open</v-icon>
              {{ $t('repo.editDialog.openLocalPath') }}
            </v-btn>
            <v-btn
              size="small"
              class="mr-0"
              color="grey-darken-1"
              variant="text"
              @click="openGitLink(repoForm)"
            >
              <v-icon start size="small">mdi-github</v-icon>
              {{ $t('repo.editDialog.repoLink') }}
            </v-btn>
            <v-btn
              size="small"
              color="primary"
              variant="elevated"
              :disabled="!selectedRepo && (!repoForm.local_path || !localFolderValid)"
              @click="saveRepo"
            >
              <v-icon start size="small">mdi-content-save</v-icon>
              {{ selectedRepo ? $t('repo.editDialog.save') : $t('repo.editDialog.create') }}
            </v-btn>
            <v-btn size="small" variant="text" color="grey-darken-1" @click="closeDialog">
              取消
            </v-btn>
          </div>
        </div>
      </v-card>
    </v-dialog>

    <!-- ========= 本地导入对话框 ========= -->
    <v-dialog v-model="localImportDialog" max-width="500" persistent>
      <v-card>
        <v-card-title class="text-h6">{{ $t('repo.localImport.title') }}</v-card-title>
        <v-card-text>
          <v-form ref="localImportRef" v-model="localImportValid">
            <v-text-field
              v-model="localImportForm.local_path"
              :label="$t('repo.localImport.rootLabel')"
              prepend-inner-icon="mdi-folder"
              :placeholder="$t('repo.localImport.rootPlaceholder')"
              required
              append-inner-icon="mdi-folder"
              @click:append-inner="selectLocalRepoPath"
            />
            <v-text-field
              v-model="localImportForm.name"
              :label="$t('repo.localImport.name')"
              prepend-inner-icon="mdi-tag"
              required
            />
            <v-text-field
              v-model="localImportForm.branch"
              :label="$t('repo.localImport.branch')"
              prepend-inner-icon="mdi-source-branch"
              required
            />
            <v-textarea
              v-model="localImportForm.desc"
              :label="$t('repo.localImport.description')"
              rows="2"
              prepend-inner-icon="mdi-text"
            />
          </v-form>
        </v-card-text>
        <v-card-actions class="justify-end">
          <v-btn text @click="closeLocalImportDialog">{{ $t('repo.localImport.cancel') }}</v-btn>
          <v-btn color="primary" :disabled="!localImportValid" @click="importLocalRepo">{{ $t('repo.localImport.import') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- ========= 快速导入对话框 ========= -->
    <v-dialog v-model="importDialog" max-width="500" persistent>
      <v-card>
        <v-card-title class="text-h6">{{ $t('repo.quickImport.title') }}</v-card-title>
        <v-card-text>
          <!-- 网络连接检查提示 -->
          <v-alert
            type="info"
            variant="tonal"
            density="compact"
            class="mb-4"
            prepend-icon="mdi-information"
          >
            <div class="text-body-2">
              <strong>{{ $t('repo.quickImport.networkLabel') }}</strong>{{ $t('repo.quickImport.networkBody') }}
              <div class="mt-1">
                <v-btn
                  size="x-small"
                  variant="outlined"
                  color="primary"
                  prepend-icon="mdi-github"
                  :loading="isCheckingConnection"
                  @click="checkGitHubConnection"
                >
                  {{ $t('repo.quickImport.checkGithubBtn') }}
                </v-btn>
              </div>
            </div>
          </v-alert>

          <v-form ref="importFormRef" v-model="importFormValid">
            <v-text-field
              v-model="importForm.repo_url"
              :label="$t('repo.quickImport.gitLinkLabel')"
              placeholder="https://github.com/username/project.git"
              prepend-inner-icon="mdi-link"
              required
              :rules="gitUrlRules"
            />
            <v-text-field
              v-model="importForm.local_path"
              :label="$t('repo.quickImport.localPathLabel')"
              :placeholder="$t('repo.quickImport.localPathPlaceholder')"
              prepend-inner-icon="mdi-folder"
              required
              append-inner-icon="mdi-folder"
              @click:append-inner="selectImportLocalPath"
            />
          </v-form>
        </v-card-text>
        <v-card-actions class="justify-end">
          <v-btn text @click="closeImportDialog">{{ $t('repo.quickImport.cancel') }}</v-btn>
          <v-btn color="primary" :disabled="!importFormValid" @click="importRepo">{{ $t('repo.quickImport.import') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snackbar.show" :color="snackbar.color" :timeout="3000">
      {{ snackbar.message }}
    </v-snackbar>

    <!-- 进度条弹窗 -->
    <v-dialog v-model="progressDialog" persistent max-width="500">
      <v-card>
        <v-card-title class="text-center">{{ progressTitle }}</v-card-title>
        <v-card-text>
          <v-progress-linear :model-value="progress" color="primary" height="25" striped>
            <template #default="{ value }">
              <strong>{{ Math.ceil(value) }}%</strong>
            </template>
          </v-progress-linear>
          <div class="text-center mt-2">{{ progressMessage }}</div>

          <!-- 网络速度显示区域 -->
          <v-divider class="my-3"></v-divider>
          <div class="network-speed-section">
            <v-row class="text-center">
              <v-col cols="6">
                <div class="speed-item">
                  <v-icon color="success" class="mr-1">mdi-download</v-icon>
                  <span class="speed-label">{{ $t('repo.progressDialog.downloadLabel') }}</span>
                  <span class="speed-value">{{ networkSpeed.downloadSpeedFormatted }}</span>
                </div>
              </v-col>
              <v-col cols="6">
                <div class="speed-item">
                  <v-icon color="info" class="mr-1">mdi-upload</v-icon>
                  <span class="speed-label">{{ $t('repo.progressDialog.uploadLabel') }}</span>
                  <span class="speed-value">{{ networkSpeed.uploadSpeedFormatted }}</span>
                </div>
              </v-col>
            </v-row>
            <div v-if="networkSpeed.interfaceName" class="text-center mt-2">
              <span class="text-caption text-grey">{{ $t('repo.progressDialog.networkInterface', { name: networkSpeed.interfaceName }) }}</span>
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
            {{ $t('repo.progressDialog.hideBackground') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 删除确认对话框 -->
    <v-dialog v-model="deleteDialog" persistent max-width="450">
      <v-card>
        <v-card-title class="text-h5">{{ $t('repo.deleteDialog.title') }}</v-card-title>
        <v-card-text>
          {{ $t('repo.deleteDialog.confirmText', { name: repoToDelete?.name }) }}
          <v-checkbox
            v-model="deleteLocalDirectory"
            :label="$t('repo.deleteDialog.alsoDeleteLocal')"
            color="error"
            class="mt-2"
          ></v-checkbox>
          <div
            v-if="deleteLocalDirectory && repoToDelete?.local_path"
            class="text-caption text-error"
          >
            {{ $t('repo.deleteDialog.localDirShow', { path: repoToDelete.local_path }) }}
          </div>
          <div
            v-else-if="deleteLocalDirectory && !repoToDelete?.local_path"
            class="text-caption text-warning"
          >
            {{ $t('repo.deleteDialog.missingLocal') }}
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="blue darken-1" text @click="closeDeleteDialog">{{ $t('repo.deleteDialog.cancel') }}</v-btn>
          <v-btn color="error darken-1" text @click="confirmDeleteRepo">{{ $t('repo.deleteDialog.confirm') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
  <!-- 简单 v-for 渲染，absolute 堆叠在右下角 -->
  <v-snackbar
    v-for="(t, i) in toasts"
    :key="t.id"
    v-model="t.visible"
    :color="t.color"
    timeout="-1"
    absolute
    bottom
    right
    :style="{ marginBottom: i * 60 + 'px' }"
  >
    {{ t.message }}
  </v-snackbar>
</template>

<script setup>
import { ref, reactive, watch, onMounted, onActivated, onUnmounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

const { t: $i18n } = useI18n()
import {
  listRepos,
  getRepo,
  createRepo,
  updateRepo,
  deleteRepo,
  listBranches,
  switchBranch
} from '../service/api'
import { omit } from '../service/str'
import { generateAvatar } from '../components/AvatarGenerator'
import { VSelect, VSnackbar } from 'vuetify/components'

// 获取 Vue Router 实例
const router = useRouter()
const route = useRoute()

// 新写法：简易 toast 列表
const toasts = ref([]) // [{ id, message, color, timeout, visible }]

function toast(message, color = 'info', timeout = 3000) {
  const id = Date.now() + Math.random() // 简单唯一 id
  toasts.value.push({ id, message, color, timeout, visible: true })
  setTimeout(() => {
    const item = toasts.value.find((t) => t.id === id)
    if (item) item.visible = false // 触发 v-snackbar 关闭
    // 再延迟一点点把对象从数组删掉
    setTimeout(() => {
      const idx = toasts.value.findIndex((t) => t.id === id)
      if (idx > -1) toasts.value.splice(idx, 1)
    }, 400)
  }, timeout)
}

// 方便调用
const toastError = (msg) => toast(msg, 'error')
const toastSuccess = (msg) => toast(msg, 'success')
const toastInfo = (msg) => toast(msg, 'info')
const toastWarning = (msg) => toast(msg, 'warning')

// 用来控制错误提示
const snackbar = reactive({
  show: false,
  message: '',
  timeout: 3000,
  color: 'info'
})
/** 队列：按先进先出依次展示 snackbar */
const snackbarQueue = ref([])



/** 将队首元素赋给 snackbar，触发显示 */
function playNextSnackbar() {
  if (snackbarQueue.value.length === 0) return
  const { msg, color, timeout } = snackbarQueue.value.shift()
  Object.assign(snackbar, { message: msg, color, timeout, show: true })
}

/** snackbar 消失以后（show=false）继续下一条 */
watch(
  () => snackbar.show,
  (val) => {
    if (!val) playNextSnackbar()
  }
)

const branchOptions = ref([])

// 组件状态
const repos = ref([])
const searchQuery = ref('')
const dialog = ref(false)
const formValid = ref(false)
const selectedRepo = ref(null)
const localFolderValid = ref(true)

// 删除确认对话框状态
const deleteDialog = ref(false)
const repoToDelete = ref(null)
const deleteLocalDirectory = ref(false)

// 进度条状态
const progressDialog = ref(false)
const progress = ref(0)
const progressTitle = ref('')
const progressMessage = ref('')
const progressTimer = ref(null)

// 网络速度监控相关数据
const networkSpeed = ref({
  downloadSpeed: 0,
  uploadSpeed: 0,
  downloadSpeedFormatted: '0 B/s',
  uploadSpeedFormatted: '0 B/s',
  interfaceName: ''
})

// GitHub连接检查相关数据
const isCheckingConnection = ref(false)

// 仓库表单数据采用 reactive 管理
const repoForm = reactive({
  name: '',
  repo_url: '',
  branch: '',
  local_path: '',
  username: '',
  password: '',
  desc: ''
})

/* ───── 本地导入 ───── */
const localImportDialog = ref(false)
const localImportValid = ref(false)
const localImportRef = ref(null)
const localImportForm = reactive({
  local_path: '',
  name: '',
  branch: 'main',
  desc: ''
})

const showLocalSnackbar = (message, color) => toast(message, color)

const showErrorSnackbar = (message) => toastError(message)

const placeholder = computed(() => $i18n('repo.toolbar.searchPlaceholder', { count: repos.value.length }))

/**
 * 拉取分支列表并写入 branchOptions。
 * 若当前 repoForm.branch 不在列表中则自动设为第一个分支。
 * @param {number} repoID
 */
async function ensureBranch(repoID) {
  try {
    const res = await listBranches(repoID)
    if (res.status === 200 && Array.isArray(res.data.data)) {
      branchOptions.value = res.data.data
      if (!branchOptions.value.includes(repoForm.branch)) {
        repoForm.branch = branchOptions.value[0] || ''
      }
    }
  } catch (e) {
    console.error('获取分支列表失败', e.response.data)
  }
}

/**
 * 尝试切换到 repoForm.branch。
 * 成功返回 true，失败返回 false（同时弹出错误提示），
 * 不向上传递异常，避免影响后续保存 / 创建逻辑。
 * @param {number} repoID
 * @returns {boolean}
 */
async function applyBranch(repoID) {
  if (!repoForm.branch) return true // 没选分支，直接视为成功
  try {
    await switchBranch(repoID, repoForm.branch)
    return true
  } catch (e) {
    console.error('切换分支失败', e.response.data)
    showErrorSnackbar(e.response.data || e)
    return false
  }
}

const openLocalImportDialog = () => {
  Object.assign(localImportForm, {
    local_path: '',
    name: '',
    branch: 'main',
    desc: ''
  })
  localImportDialog.value = true
}

const closeLocalImportDialog = () => {
  localImportDialog.value = false
}

const selectLocalRepoPath = async () => {
  try {
    const result = await window.electron.invoke('dialog:openDirectory', {
      defaultPath: localImportForm.local_path,
      properties: ['openDirectory']
    })
    if (!result.canceled && result.filePaths?.length > 0) {
      localImportForm.local_path = result.filePaths[0]
      // 默认仓库名取文件夹名
      const path = await window.electron.path
      localImportForm.name = path.basename(localImportForm.local_path)
    }
  } catch (e) {
    console.error(e)
  }
}

// 计算属性：过滤后的仓库列表
const filteredRepos = computed(() => {
  if (!searchQuery.value.trim()) {
    return repos.value
  }

  const query = searchQuery.value.toLowerCase().trim()
  return repos.value.filter((repo) => {
    // 搜索字段：name, repo_url, local_path, branch, desc
    const searchFields = [
      repo.name || '',
      repo.repo_url || '',
      repo.local_path || '',
      repo.branch || '',
      repo.desc || ''
    ]

    return searchFields.some((field) => field.toLowerCase().includes(query))
  })
})

// 搜索处理函数
const handleSearch = () => {
  // 搜索是通过计算属性自动响应的，这里可以添加额外的搜索逻辑
  console.log('搜索关键词:', searchQuery.value)
}

// 清除搜索
const clearSearch = () => {
  searchQuery.value = ''
}

// 获取仓库列表（尽量用 async/await，提高可读性和错误处理能力）
const fetchRepos = async () => {
  try {
    const response = await listRepos()
    if (response.status === 200) {
      // 按照id降序排序后赋值
      repos.value = Array.isArray(response.data)
        ? response.data.sort((a, b) => b.id - a.id)
        : response.data
    } else {
      // 处理非200状态码，从响应体中提取错误信息
      const errorMsg = response.data || '无法获取仓库列表'
      showErrorSnackbar(errorMsg)
    }
  } catch (err) {
    console.error('获取仓库列表错误:', err)
    // 捕获网络错误或其他异常
    const errorMsg = err.response?.data || err.message || '拉取仓库失败'
    showErrorSnackbar(errorMsg)
  }
}

// 预览仓库内容，使用 Vue Router 进行跳转
const previewRepo = (item) => {
  if (item.local_path) {
    console.log('跳转到文件浏览器页面，路径：', item.local_path)
    router.push({
      name: 'finder',
      params: {
        localPath: item.local_path
      }
    })
  } else {
    alert('该仓库未配置本地路径')
  }
}

const jumpToFm = () => {
  closeDialog()
  // 通过新增标签页的形式跳转到构建索引页面
  try {
    const event = new CustomEvent('addNewTab', {
      detail: {
        route: '/scan',
        title: '上下文索引'
      }
    })
    window.dispatchEvent(event)
  } catch (error) {
    console.error('新增标签页失败:', error)
    // 降级处理：使用普通路由跳转
    router.push({
      name: 'scan'
    }).catch((err) => {
      if (err.name !== 'NavigationDuplicated') {
        console.error(err)
      }
    })
  }
}

// 打开本地路径
const openLocalPath = (repo) => {
  if (!repo.local_path) {
    toastWarning('该仓库未配置本地路径')
    return
  }

  // 使用electron的shell模块打开本地文件夹
  window.electron.shell
    .openPath(repo.local_path)
    .then(() => {
      toastSuccess('已打开本地路径')
    })
    .catch((error) => {
      toastError('打开本地路径失败：' + error.message)
    })
}

// 打开Git链接的小窗口
const openGitLink = (repo) => {
  if (!repo.repo_url) {
    toastWarning('该仓库未配置Git链接')
    return
  }

  // 优先使用 Electron 的 openNewWindow 方法
  if (window.electron && typeof window.electron.openNewWindow === 'function') {
    window.electron.openNewWindow(repo.repo_url)
  } else {
    // 降级到使用 window.open
    const gitWindow = window.open(
      repo.repo_url,
      'gitLink',
      'width=800,height=600,scrollbars=yes,resizable=yes,toolbar=no,menubar=no,location=no'
    )

    if (!gitWindow) {
      // 如果弹窗被阻止，提示用户
      toastError('弹窗被浏览器阻止，请允许弹窗或手动访问：' + repo.repo_url)
    }
  }
}

// 打开新增仓库对话框，同时重置表单
const openNewRepoDialog = () => {
  selectedRepo.value = null
  Object.assign(repoForm, {
    name: '',
    repo_url: '',
    branch: '',
    local_path: '',
    username: '',
    password: '',
    desc: ''
  })
  dialog.value = true
}

// 编辑仓库详情，从后端获取数据，并填充表单
const viewRepo = async (item) => {
  try {
    const response = await getRepo(item.id)
    selectedRepo.value = response.data
    Object.assign(repoForm, {
      name: response.data.name,
      repo_url: response.data.repo_url,
      branch: response.data.branch,
      local_path: response.data.local_path,
      username: response.data.username,
      password: response.data.password,
      desc: response.data.desc
    })
    await ensureBranch(response.data.id) // ⭐️ 这里拉取分支列表
    dialog.value = true
  } catch (err) {
    console.error('获取仓库详情错误:', err)
    const errorMsg = err.response?.data || err.message || '获取仓库详情失败'
    showErrorSnackbar(errorMsg)
  }
}

// 启动网络监控
const startNetworkMonitoring = async () => {
  try {
    await window.electron.startNetworkMonitor()

    // 监听网络速度更新事件
    window.electron.onNetworkSpeedUpdate((data) => {
      networkSpeed.value = {
        downloadSpeed: data.downloadSpeed,
        uploadSpeed: data.uploadSpeed,
        downloadSpeedFormatted: data.downloadSpeedFormatted,
        uploadSpeedFormatted: data.uploadSpeedFormatted,
        interfaceName: data.interfaceName
      }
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
    // 重置网络速度数据
    networkSpeed.value = {
      downloadSpeed: 0,
      uploadSpeed: 0,
      downloadSpeedFormatted: '0 B/s',
      uploadSpeedFormatted: '0 B/s',
      interfaceName: ''
    }
  } catch (error) {
    console.error('停止网络监控失败:', error)
  }
}

// 检查GitHub连接状态
const checkGitHubConnection = async () => {
  isCheckingConnection.value = true
  try {
    const proxyResult = await window.electron.getProxyConfig()
    if (proxyResult.success && proxyResult.test) {
      if (proxyResult.test.success) {
        snackbar.message = '✅ GitHub连接正常，可以开始导入'
        snackbar.color = 'success'
      } else {
        snackbar.message = '⚠️ GitHub连接异常，请检查VPN或网络代理设置'
        snackbar.color = 'warning'
      }
    } else {
      snackbar.message = '⚠️ 无法检测GitHub连接状态，请确保网络正常'
      snackbar.color = 'warning'
    }
  } catch (error) {
    console.warn('检查GitHub连接状态失败:', error)
    snackbar.message = '⚠️ 检查GitHub连接失败，请确保网络正常'
    snackbar.color = 'error'
  } finally {
    isCheckingConnection.value = false
    snackbar.show = true
  }
}

// 启动进度条模拟
const startProgressSimulation = () => {
  // 设置初始状态
  progress.value = 0
  progressTitle.value = selectedRepo.value ? '正在更新仓库' : '正在创建仓库'
  progressMessage.value = '正在初始化...'
  progressDialog.value = true

  // 启动网络监控
  startNetworkMonitoring()

  // 清除可能存在的旧定时器
  if (progressTimer.value) {
    clearInterval(progressTimer.value)
  }

  // 创建新的定时器，模拟进度增长
  progressTimer.value = setInterval(() => {
    if (progress.value < 90) {
      // 非线性增长，开始快，接近90%时变慢
      const increment = (90 - progress.value) / 10
      progress.value += Math.max(0.5, increment)

      // 根据进度更新消息
      if (progress.value < 30) {
        progressMessage.value = '正在准备仓库数据...'
      } else if (progress.value < 60) {
        progressMessage.value = '正在处理仓库信息...'
      } else {
        progressMessage.value = '即将完成，请稍候...'
      }
    }
  }, 200) // 每200毫秒更新一次
}

// 隐藏进度条弹窗（后台运行）
const hideProgressDialog = () => {
  progressDialog.value = false
  toastInfo('任务已转入后台运行，完成后将自动通知')
}

// 完成进度条
const completeProgress = async (success = true) => {
  // 停止网络监控
  await stopNetworkMonitoring()

  // 清除定时器
  if (progressTimer.value) {
    clearInterval(progressTimer.value)
    progressTimer.value = null
  }

  if (success) {
    // 成功完成，直接设置为100%
    progress.value = 100
    progressMessage.value = selectedRepo.value ? '仓库更新成功！' : '仓库创建成功！'

    // 短暂显示100%后关闭进度条
    setTimeout(() => {
      progressDialog.value = false
      // 重置进度
      progress.value = 0
    }, 1000)
  } else {
    // 失败，关闭进度条
    progressDialog.value = false
    // 重置进度
    progress.value = 0
  }
}

// 保存仓库（判断更新或新增）
const saveRepo = async () => {
  // 验证 Git 链接（新增仓库时必须填写）
  if (!selectedRepo.value && (!repoForm.repo_url || !repoForm.repo_url.trim())) {
    showErrorSnackbar('Git 链接不能为空，请填写有效的 Git 仓库链接')
    return
  }

  // 验证 Git 链接格式（如果填写了链接）
  if (repoForm.repo_url && repoForm.repo_url.trim()) {
    const gitPattern = /^https?:\/\/[^\s]+$/
    if (!gitPattern.test(repoForm.repo_url.trim())) {
      showErrorSnackbar('请输入有效的 Git HTTP/HTTPS 链接格式，例如：https://github.com/username/project.git')
      return
    }
  }

  // 检查目标目录是否为空（仅新增仓库时）
  if (!selectedRepo.value && repoForm.local_path && repoForm.local_path.trim()) {
    const targetPath = repoForm.local_path.trim()
    try {
      // 检查目录是否存在
      const exists = await window.electron.checkPathExists(targetPath)
      if (exists) {
        // 读取目录内容
        const files = await window.electron.fs.promises.readdir(targetPath)
        // 过滤掉常见的系统文件
        const validFiles = files.filter(
          (f) => f !== '.DS_Store' && f !== 'Thumbs.db' && f !== '.git' && f !== '.vscode'
        )

        if (validFiles.length > 0) {
          showErrorSnackbar('目标目录不为空，请清空该文件夹或选择其他目录')
          // 打开目录供用户清理
          await window.electron.shell.openPath(targetPath)
          return
        }
      }
    } catch (error) {
      console.error('检查目录状态失败:', error)
      // 如果只是读取失败，可能存在权限问题，可以提醒用户但暂不阻止（或者阻止更安全）
      // 这里选择不阻止，让后续流程处理
    }
  }

  // 启动进度条模拟
  startProgressSimulation()
  try {
    if (selectedRepo.value) {
      console.log('now branch', repoForm.branch)
      const repo = await getRepo(selectedRepo.value.id)
      console.log('old branch', repo.data.branch)
      await updateRepo(selectedRepo.value.id, {
        repo_url: repoForm.repo_url,
        branch: repoForm.branch,
        local_path: repoForm.local_path,
        username: repoForm.username,
        password: repoForm.password,
        name: repoForm.name,
        desc: repoForm.desc,
        pull: false
      })
      // ② 只有分支真的改动才切换
      if (repo.data.branch !== repoForm.branch) {
        console.log('yes!')
        await applyBranch(selectedRepo.value.id)
      }
    } else {
      // 新增操作：发送完整数据
      await createRepo({
        repo_url: repoForm.repo_url,
        branch: repoForm.branch,
        local_path: repoForm.local_path,
        username: repoForm.username,
        password: repoForm.password,
        name: repoForm.name,
        desc: repoForm.desc,
        pull: true
      })
    }
    // 操作成功，完成进度条
    completeProgress(true)
    dialog.value = false
    await fetchRepos()

    // 显示成功提示
    showLocalSnackbar(selectedRepo.value ? '仓库更新成功' : '仓库创建成功', 'success')
  } catch (err) {
    console.error(selectedRepo.value ? '更新仓库错误:' : '新增仓库错误:', err)

    // 操作失败，停止进度条
    completeProgress(false)

    // 特殊处理超时错误
    if (err.code === 'ECONNABORTED' && err.message.includes('timeout')) {
      showErrorSnackbar('请求超时，服务器处理时间较长，请稍后刷新页面查看是否操作成功')
    } else {
      const errorMsg =
        err.response?.data || err.message || (selectedRepo.value ? '更新仓库失败' : '新增仓库失败')
      showErrorSnackbar(errorMsg)
    }
  }
}

// 删除仓库操作 - 打开确认对话框
const deleteRepoo = (item) => {
  repoToDelete.value = item
  deleteLocalDirectory.value = false // 重置复选框状态
  deleteDialog.value = true
}

// 确认删除仓库
const confirmDeleteRepo = async () => {
  if (!repoToDelete.value) return

  const repoId = repoToDelete.value.id
  const repoName = repoToDelete.value.name
  const shouldDeleteLocal = deleteLocalDirectory.value

  closeDeleteDialog() // 先关闭对话框

  try {
    // 调用后端删除接口，并根据复选框状态传递 deleteLocal 参数
    await deleteRepo(repoId, { deleteLocal: shouldDeleteLocal }) // 正确传递查询参数
    fetchRepos() // 重新获取列表
    showLocalSnackbar(
      `仓库 ${repoName} 删除成功` + (shouldDeleteLocal ? '（本地目录已删除）' : ''),
      'error'
    )
  } catch (err) {
    console.error('删除仓库错误:', err)
    const errorMsg = err.response?.data || err.message || '删除仓库失败'
    showErrorSnackbar(errorMsg)
  }
}

// 关闭删除确认对话框
const closeDeleteDialog = () => {
  deleteDialog.value = false
  repoToDelete.value = null // 清除待删除的仓库信息
}

// 关闭（新增/编辑）对话框
const closeDialog = () => {
  dialog.value = false
}

// 获取头像图标（利用外部生成函数）
const getAvatarIcon = (repoId) => {
  if (!repoId) {
    return '' // 如果 repoId 无效，则返回空字符串
  }
  // 当repoId为'new'或非数字时，使用固定的数值作为种子
  if (repoId === 'new' || isNaN(Number(repoId))) {
    return generateAvatar(12345) // 使用固定数值作为种子
  }
  return generateAvatar(repoId)
}

// 处理本地路径选择（使用 Electron 的 IPC 调用）
const handleLocalPathClick = async () => {
  // 编辑时不允许更改
  if (selectedRepo.value !== null) return

  if (!repoForm.name || !repoForm.repo_url) {
    alert('请先填写名称和仓库 URL')
    return
  }

  try {
    const result = await window.electron.invoke('dialog:openDirectory', {
      defaultPath: repoForm.local_path,
      properties: ['openDirectory']
    })
    if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
      const selectedPath = result.filePaths[0]
      const fs = await window.electron.fs
      const path = await window.electron.path
      // 判断选中文件夹是否为空
      const folderContent = fs.readdirSync(selectedPath)
      if (folderContent.length === 0) {
        repoForm.local_path = selectedPath
        showLocalSnackbar('选中的文件夹为空，直接使用该目录。', 'info')
      } else {
        // 文件夹不为空，自动创建子文件夹，去掉名称里的所有点和.git后缀
        const rawName = repoForm.name
        const safeName = rawName.replace(/\./g, '').replace(/\.git$/, '')
        const newFolderPath = path.join(selectedPath, safeName)
        if (!fs.existsSync(newFolderPath)) {
          fs.mkdirSync(newFolderPath)
          showLocalSnackbar(`已自动创建 ${newFolderPath} 文件夹`, 'info')
        }
        repoForm.local_path = newFolderPath
      }
      localFolderValid.value = true
    }
  } catch (err) {
    console.error(err)
  }
}
// 选择本地路径（快速导入对话框中使用）
const selectImportLocalPath = async () => {
  try {
    const result = await window.electron.invoke('dialog:openDirectory', {
      defaultPath: importForm.local_path,
      properties: ['openDirectory']
    })
    if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
      const selectedPath = result.filePaths[0]
      const fs = await window.electron.fs
      const path = await window.electron.path
      // 判断选中文件夹是否为空
      const folderContent = fs.readdirSync(selectedPath)
      if (folderContent.length === 0) {
        importForm.local_path = selectedPath
        showLocalSnackbar('选中的文件夹为空，直接使用该目录。', 'info')
      } else {
        // 文件夹不为空，自动创建子文件夹，去掉名称里的所有点和.git后缀
        const rawRepoName = extractNameFromUrl(importForm.repo_url)
        const safeRepoName = rawRepoName.replace(/\./g, '').replace(/\.git$/, '')
        const newFolderPath = path.join(selectedPath, safeRepoName)
        if (!fs.existsSync(newFolderPath)) {
          fs.mkdirSync(newFolderPath)
          showLocalSnackbar(`已自动创建 ${newFolderPath} 文件夹`, 'info')
        }
        importForm.local_path = newFolderPath
      }
      localFolderValid.value = true
    }
  } catch (e) {
    console.error(e)
  }
}

// ================= 快速导入 =================
const importDialog = ref(false)
const importFormValid = ref(false)
const importFormRef = ref(null)
const importForm = reactive({
  repo_url: '',
  local_path: ''
})

// Git URL 验证规则
const gitUrlRules = [
  (v) => !!v || 'Git 链接不能为空',
  (v) => {
    if (!v) return true
    const gitPattern = /^https?:\/\/[^\s]+$/
    return gitPattern.test(v) || '请输入有效的 Git HTTP/HTTPS 链接格式'
  }
]

// 监听 repo_url 变化，自动更新本地路径
watch(
  () => importForm.repo_url,
  async (newUrl) => {
    if (newUrl && newUrl.trim()) {
      const repoName = extractNameFromUrl(newUrl)
      if (repoName !== 'unknown') {
        // 根据系统类型选择基础路径
        let basePath
        if (window.electron.platform === 'win32') {
          // Windows系统使用Documents目录
          basePath = await window.electron.getDocumentsPath()
        } else {
          // macOS和Linux使用用户主目录
          basePath = await window.electron.homeDir
        }
        // 更新本地路径，使用仓库名作为文件夹名
        importForm.local_path = window.electron.path.join(basePath, 'githave', repoName)
      }
    }
  }
)

const openImportDialog = async () => {
  // 根据系统类型选择默认路径
  let basePath
  if (window.electron.platform === 'win32') {
    // Windows系统使用Documents目录
    basePath = await window.electron.getDocumentsPath()
  } else {
    // macOS和Linux使用用户主目录
    basePath = await window.electron.homeDir
  }
  importForm.local_path = window.electron.path.join(basePath, 'githave')
  importForm.repo_url = ''
  importDialog.value = true
}

const closeImportDialog = () => {
  importDialog.value = false
}

// 工具：从 git URL 提取仓库名作为默认名称
const extractNameFromUrl = (url) => {
  if (!url) return 'unknown'
  const match = url.match(/([^/]+?)(?:\.git)?(?:\/)?$/)
  return match ? match[1] : 'unknown'
}

const importRepo = async () => {
  if (!importFormValid.value) return

  // 验证 Git 链接是否为空
  if (!importForm.repo_url || !importForm.repo_url.trim()) {
    showErrorSnackbar('Git 链接不能为空，请填写有效的 Git 仓库链接')
    return
  }

  // 验证 Git 链接格式
  const gitPattern = /^https?:\/\/[^\s]+$/
  if (!gitPattern.test(importForm.repo_url.trim())) {
    showErrorSnackbar('请输入有效的 Git HTTP/HTTPS 链接格式，例如：https://github.com/username/project.git')
    return
  }

  // 显示进度条复用现有逻辑
  startProgressSimulation()
  const repoName = extractNameFromUrl(importForm.repo_url)

  try {
    await createRepo({
      name: repoName,
      repo_url: importForm.repo_url,
      branch: 'main', // 默认分支，可根据需要调整或让后端自动识别
      local_path: importForm.local_path,
      username: '',
      password: '',
      desc: '',
      pull: true // 克隆后立即拉取/校验
    })

    completeProgress(true)
    closeImportDialog()
    fetchRepos()
    showLocalSnackbar('仓库导入成功', 'success')
  } catch (err) {
    console.error('导入仓库失败:', err)
    completeProgress(false)
    const errorMsg = err.response?.data || err.message || '导入仓库失败'
    showErrorSnackbar(errorMsg)
  }
}

const importLocalRepo = async () => {
  if (!localImportValid.value) return

  startProgressSimulation()
  try {
    await createRepo({
      name: localImportForm.name,
      repo_url: '', // 本地仓库无需远程 URL
      branch: localImportForm.branch,
      local_path: localImportForm.local_path,
      username: '',
      password: '',
      desc: localImportForm.desc,
      pull: false // 不执行克隆
    })

    completeProgress(true)
    closeLocalImportDialog()
    fetchRepos()
    showLocalSnackbar('本地仓库导入成功', 'success')
  } catch (err) {
    console.error('本地导入失败:', err)
    completeProgress(false)
    const errorMsg = err.response?.data || err.message || '本地导入失败'
    showErrorSnackbar(errorMsg)
  }
}

onActivated(() => {
  if (route.name === 'repo' && route.query.action === 'local' && !localImportDialog.value) {
    openLocalImportDialog()
  }
})

onUnmounted(() => window.removeEventListener('repo-imported', handleRepoImported))

onMounted(() => {
  fetchRepos()
  // 监听全局仓库导入事件
  window.addEventListener('repo-imported', handleRepoImported)
})

// 处理仓库导入成功事件
const handleRepoImported = () => {
  fetchRepos()
}
</script>

<style scoped>
/* ============================================================
 * 身份证卡片样式 (Holographic Minimalist Edition)
 * ============================================================ */
.id-card {
  width: 100%;
  height: 100%;
  margin: 10px 10px;
  padding: 24px 24px 44px;
  font-size: calc(14px + 0.3vw); 
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  position: relative;
  border-radius: var(--gh-radius-lg);
  overflow: hidden;
  transition: all var(--gh-duration-normal) var(--gh-ease);
}

.id-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px var(--gh-overlay);
  border-color: var(--gh-border-hover);
}

/* Remove old background SVGs and pseudo elements completely */
.id-card::before, .id-card-edit::before {
  display: none !important;
}

.id-card-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 24px;
  position: relative;
  z-index: 1;
}

.id-card-title {
  font-size: 20px;
  font-family: var(--gh-font-sans);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin-bottom: 4px;
}

.id-card-subtitle {
  font-family: var(--gh-font-mono);
  font-size: 11px;
  letter-spacing: 1px;
  color: var(--gh-text-3);
  text-transform: uppercase;
}

.id-card-content {
  display: flex;
  position: relative;
  z-index: 1;
}

.id-card-left {
  flex: 0 0 200px;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-right: 20px;
  border-right: 1px dashed var(--gh-border);
}

.avatar-icon {
  color: var(--gh-text-2);
  margin-bottom: 16px;
  opacity: 0.8;
  filter: grayscale(0.5);
  transition: all var(--gh-duration-normal) var(--gh-ease);
}
.id-card:hover .avatar-icon {
  opacity: 1;
  filter: grayscale(0);
}

.repo-name {
  font-size: 16px;
  font-family: var(--gh-font-mono);
  font-weight: var(--gh-weight-semibold);
  text-align: center;
  color: var(--gh-text-1);
  word-break: break-word;
}

.id-card-right {
  flex: 1;
  padding-left: 20px;
}

.info-item {
  margin-bottom: 16px;
}

.label {
  display: block;
  font-size: 11px;
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  margin-bottom: 4px;
  text-transform: uppercase;
}

.value {
  display: block;
  font-size: 14px;
  font-family: var(--gh-font-sans);
  color: var(--gh-text-2);
  word-break: break-word;
}

.id-card-footer {
  position: absolute;
  bottom: 20px;
  left: 24px;
  right: 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  z-index: 1;
  border-top: 1px solid var(--gh-border-subtle);
  padding-top: 16px;
}

.id-number {
  font-family: var(--gh-font-mono);
  font-size: 14px;
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-3);
  letter-spacing: 0.5px;
}

.action-buttons {
  display: flex;
  gap: 8px;
}

/* Edit Modal Card */
.id-card-edit {
  width: 650px; 
  height: 680px; 
  margin: 10px;
  padding: 24px;
  padding-bottom: 70px;
  background-color: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  position: relative;
  border-radius: var(--gh-radius-lg);
  box-shadow: 0 12px 32px var(--gh-overlay);
  overflow: hidden;
}

.edit-form-content {
  flex-direction: column;
  overflow-y: auto;
  max-height: 260px;
  padding-right: 12px;
  position: relative;
  z-index: 1;
}
.edit-form-content::-webkit-scrollbar {
  width: 6px;
}
.edit-form-content::-webkit-scrollbar-thumb {
  background-color: var(--gh-border);
  border-radius: 4px;
}

.edit-form {
  width: 100%;
}

.custom-field {
  margin-bottom: 8px;
  font-size: 14px;
  color: var(--gh-text-1);
}

.ellipsis {
  display: inline-block;
  max-width: 80ch;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* 搜索框覆盖样式 - Holographic */
.search-field {
  transition: all var(--gh-duration-normal) var(--gh-ease);
}
.search-field .v-field {
  border-radius: var(--gh-radius-lg);
  background-color: var(--gh-bg-1) !important;
  border: 1px solid var(--gh-border);
}
.search-field .v-field--focused {
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 1px var(--gh-brand);
}

/* Global scroll and row layout */
.v-container {
  padding: 0;
  height: calc(100vh - 150px);
  overflow-y: auto;
}
.v-row {
  justify-content: center;
}
</style>
