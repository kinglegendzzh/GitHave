<template>
  <div class="qs-page">
    <!-- Loading -->
    <div v-if="loading" class="qs-loading">
      <img :src="dynamicLoadingSvg" alt="Loading" class="qs-loading-img" />
    </div>

    <!-- Main Content -->
    <div v-else class="qs-content">

      <!-- ── Hero Section: Pretext Kinetic Matrix ── -->
      <section class="qs-hero">
        
        <!-- Pretext Canvas Matrix -->
        <div class="qs-hero-artwork">
          <canvas ref="matrixCanvas" class="qs-hero-webgl"></canvas>
          <div class="qs-hero-overlay"></div>
        </div>
        <!-- Back to onboarding -->
        <button class="qs-hero-back" @click="jumpToRoute('/onboarding')">
          <v-icon size="14">mdi-arrow-left</v-icon>
          <span>Environment Setup</span>
        </button>

        <div class="qs-hero-inner" ref="heroRef" :style="heroParallaxStyle">
          <div class="qs-hero-logo gh-reveal" style="transform: translateZ(40px)">
            <img :src="logoSrc" alt="GitHave" class="qs-logo-img" />
          </div>

          <h1 class="qs-hero-title gh-reveal" style="transform: translateZ(80px)">
            把任何 Git 仓库<br />扔进来<br />
            <span class="qs-hero-title-em">立马看懂它的全貌</span>
          </h1>

          <ul class="qs-hero-bullets gh-reveal" style="transform: translateZ(50px)">
            <li><v-icon size="14">mdi-telescope</v-icon><span>可视化结构</span></li>
            <li><v-icon size="14">mdi-book-search</v-icon><span>自然语言搜代码</span></li>
            <li><v-icon size="14">mdi-file-document-outline</v-icon><span>AI 写架构报告</span></li>
          </ul>

          <div class="qs-hero-actions gh-reveal" style="transform: translateZ(100px)">
            <button class="qs-btn qs-btn-primary" @click="scrollToHub">
              <span>一键开始 · 把仓库扔进来</span>
              <v-icon size="16">mdi-arrow-down</v-icon>
            </button>
          </div>

          <button class="qs-scroll-hint gh-reveal" @click="scrollToSteps">
            <span>四步教学（可选）</span>
            <v-icon size="14">mdi-chevron-down</v-icon>
          </button>
        </div>
      </section>

      <!-- ── Hub: 单一动作中心（环境合约 + 入料口 + 速度档位） ── -->
      <section class="qs-hub" id="hub-section">
        <div class="qs-section-inner">
          <!-- ① 环境合约层：透明告知前置条件 -->
          <div class="qs-env-bar gh-reveal">
            <span
              class="qs-env-chip"
              :class="envClassFor(envStatus.app)"
              :title="envHintFor('app')"
            >
              <v-icon size="12">{{ envIconFor(envStatus.app) }}</v-icon>
              核心服务
            </span>
            <span
              class="qs-env-chip"
              :class="envClassFor(envStatus.fm)"
              :title="envHintFor('fm')"
            >
              <v-icon size="12">{{ envIconFor(envStatus.fm) }}</v-icon>
              索引服务
            </span>
            <span
              class="qs-env-chip"
              :class="envClassFor(envStatus.git)"
              :title="envHintFor('git')"
            >
              <v-icon size="12">{{ envIconFor(envStatus.git) }}</v-icon>
              Git
            </span>
            <span
              class="qs-env-chip qs-env-chip--ai"
              :title="aiReady ? 'AI 已就绪' : '未配置 AI，首次使用时会引导启用 GitHave AI（赠 1 万 tokens）'"
              @click="jumpToRoute('/model')"
            >
              <v-icon size="12">{{ aiReady ? 'mdi-check-circle' : 'mdi-brain' }}</v-icon>
              {{ aiReady ? 'AI 已就绪' : 'AI 待启用' }}
            </span>
            <span class="qs-env-spacer"></span>
            <button v-if="hasEnvIssue" class="qs-env-fix" @click="jumpToRoute('/onboarding')">
              <v-icon size="12">mdi-wrench</v-icon>
              一键修复
            </button>
          </div>

          <!-- ② 入料口：dropzone + URL 输入 + 选文件夹 + 剪贴板嗅探 -->
          <div
            class="qs-dropzone gh-reveal"
            :class="{ 'qs-dropzone--hover': isDragging, 'qs-dropzone--ready': hasInput }"
            @dragenter.prevent="isDragging = true"
            @dragover.prevent="isDragging = true"
            @dragleave.prevent="isDragging = false"
            @drop.prevent="onDropFolder"
          >
            <div class="qs-dropzone-icon">
              <v-icon size="44">{{
                hasInput ? 'mdi-check-circle' : 'mdi-folder-arrow-down-outline'
              }}</v-icon>
            </div>

            <div class="qs-dropzone-main">
              <div v-if="!hasInput" class="qs-dropzone-prompt">
                <strong>把仓库扔到这里</strong>
                <span>拖入本地文件夹 / 粘贴 GitHub URL / 点击右侧按钮选择</span>
              </div>
              <div v-else class="qs-dropzone-summary">
                <strong>已识别：{{ inputDisplay }}</strong>
                <button class="qs-dropzone-reset" @click.stop="resetInput">
                  <v-icon size="12">mdi-close</v-icon>更换
                </button>
              </div>

              <div class="qs-dropzone-inputs">
                <input
                  v-model="urlInput"
                  type="text"
                  class="qs-dropzone-url"
                  placeholder="粘贴 https://github.com/... 或 git@github.com:..."
                  spellcheck="false"
                  @paste="onUrlPaste"
                  @input="onUrlInput"
                />
                <button class="qs-dropzone-btn" @click="pickLocalFolder">
                  <v-icon size="14">mdi-folder-open</v-icon>
                  选择本地文件夹
                </button>
              </div>
            </div>

            <transition name="qs-fade">
              <div v-if="clipboardHint && !hasInput" class="qs-clipboard-hint">
                <v-icon size="14">mdi-clipboard-text-outline</v-icon>
                <span>检测到剪贴板：{{ clipboardHint }}</span>
                <button class="qs-clipboard-use" @click="useClipboardHint">使用 →</button>
              </div>
            </transition>
          </div>

          <!-- ③ 速度档位 -->
          <div class="qs-modes gh-reveal">
            <h3 class="qs-modes-title">今天怎么读这个仓库？</h3>
            <div class="qs-modes-grid">
              <label
                v-for="mode in indexModes"
                :key="mode.key"
                class="qs-mode-card"
                :class="{
                  'qs-mode-card--active': selectedMode === mode.key,
                  'qs-mode-card--disabled': mode.disabled
                }"
              >
                <input
                  type="radio"
                  :value="mode.key"
                  v-model="selectedMode"
                  :disabled="mode.disabled"
                />
                <div class="qs-mode-head">
                  <v-icon
                    size="20"
                    :color="selectedMode === mode.key ? 'primary' : undefined"
                  >{{ mode.icon }}</v-icon>
                  <span class="qs-mode-name">{{ mode.title }}</span>
                  <span class="qs-mode-time">{{ mode.eta }}</span>
                </div>
                <p class="qs-mode-desc">{{ mode.hint }}</p>
                <span v-if="mode.tag" class="qs-mode-tag">{{ mode.tag }}</span>
              </label>
            </div>
          </div>

          <!-- ④ 收口 CTA -->
          <div class="qs-hub-cta gh-reveal">
            <button
              class="qs-btn qs-btn-primary qs-btn-jumbo"
              :disabled="!canStart"
              @click="startNow"
            >
              <v-icon size="18">mdi-rocket-launch</v-icon>
              <span>{{ ctaLabel }}</span>
              <v-icon size="16">mdi-arrow-right</v-icon>
            </button>
            <button class="qs-hub-cta-demo" @click="useDemoRepo">
              想看产品长什么样？用示例仓库试试 →
            </button>
          </div>
        </div>
      </section>

      <!-- ── Steps Section ── -->
      <section class="qs-steps" id="steps-section">
        <div class="qs-section-inner">
          <h2 class="qs-section-title gh-reveal">四步开始</h2>

          <div class="qs-steps-grid">
            <div
              v-for="(step, index) in steps"
              :key="index"
              class="qs-step-col gh-reveal"
              :class="{ 'qs-step-active': activeStep === index }"
              @click="activeStep = index"
            >
              <!-- Step header -->
              <div class="qs-step-head">
                <span class="qs-step-num">{{ index + 1 }}</span>
                <span class="qs-step-label">{{ step.title }}</span>
                <v-chip
                  v-if="step.optional"
                  size="x-small"
                  variant="outlined"
                  class="qs-optional-tag"
                >可选</v-chip>
              </div>

              <!-- Sub-step list -->
              <ul v-if="step.subSteps" class="qs-sub-list">
                <li
                  v-for="(sub, si) in step.subSteps"
                  :key="si"
                  class="qs-sub-item-wrap"
                >
                  <div
                    class="qs-sub-item"
                    :class="{ 'qs-sub-active': step.selectedSubStep === sub }"
                    @click.stop="selectSubStep(step, sub)"
                  >
                    <v-icon size="14" class="qs-sub-icon">{{ sub.icon }}</v-icon>
                    <span>{{ sub.title }}</span>
                  </div>
                  <div class="qs-sub-accordion" :class="{ 'expanded': step.selectedSubStep === sub }">
                    <div class="qs-sub-accordion-inner">
                      <v-icon size="12" class="qs-sub-desc-icon">mdi-information-outline</v-icon>
                      <span>{{ sub.description }}</span>
                    </div>
                  </div>
                </li>
              </ul>

              <!-- Branch cards (Step 4: Explore) -->
              <div v-if="step.branches" class="qs-branch-grid">
                <button
                  v-for="(branch, bi) in step.branches"
                  :key="bi"
                  class="qs-branch-item"
                  @click.stop="jumpToRoute(branch.value)"
                >
                  <v-icon size="18">{{ branch.icon }}</v-icon>
                  <span>{{ branch.title }}</span>
                </button>
              </div>

              <!-- CTA -->
              <button
                v-if="step.route && !step.branches"
                class="qs-step-cta"
                @click.stop="jumpToRoute(step.route)"
              >
                {{ step.buttonText || '开始使用' }}
                <v-icon size="14">mdi-arrow-right</v-icon>
              </button>
            </div>
          </div>

          <!-- Sub-step description -->

        </div>
      </section>

      <!-- ── Features Section ── -->
      <section class="qs-features" id="features-section">
        <div class="qs-section-inner">
          <h2 class="qs-section-title gh-reveal">核心功能</h2>

          <div class="qs-features-grid">
            <div
              v-for="(feature, fi) in aiFeatures"
              :key="fi"
              class="qs-feature-card gh-reveal gh-feature"
              @click="jumpToRoute(feature.route)"
            >
              <!-- ── Animated Graphic Area ── -->
              <div class="qs-feature-graphic">
                <div class="qs-graphic-glow"></div>
                
                <template v-if="feature.id === 'space'">
                  <div class="anim-space">
                    <div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div>
                    <v-icon size="32" class="anim-icon">mdi-telescope</v-icon>
                  </div>
                </template>

                <template v-else-if="feature.id === 'search'">
                  <div class="anim-search">
                    <div class="search-bar">
                      <v-icon size="16">mdi-magnify</v-icon>
                      <div class="typing-line"></div>
                    </div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'graph'">
                  <div class="anim-graph">
                    <div class="node n1"></div><div class="line l1"></div>
                    <div class="node n2"></div><div class="line l2"></div>
                    <div class="node n3"></div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'report'">
                  <div class="anim-report">
                    <div class="doc doc1"></div>
                    <div class="doc doc2"></div>
                    <div class="doc doc3"></div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'commit'">
                  <div class="anim-commit">
                    <div class="commit-line"></div>
                    <div class="commit-dot d1"></div>
                    <div class="commit-dot d2"></div>
                    <div class="commit-dot d3"></div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'finder'">
                  <div class="anim-finder">
                    <div class="code-line c1"></div>
                    <div class="code-line c2"></div>
                    <div class="code-line c3"></div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'model'">
                  <div class="anim-model">
                    <v-icon size="32" class="model-core">mdi-brain</v-icon>
                    <div class="orbit o1"></div>
                    <div class="orbit o2"><div class="particle"></div></div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'index'">
                  <div class="anim-index">
                    <div class="db-stack">
                      <div class="db-layer"></div><div class="db-layer"></div><div class="db-layer"></div>
                      <div class="scanner"></div>
                    </div>
                  </div>
                </template>

                <template v-else-if="feature.id === 'agent'">
                  <div class="anim-agent">
                    <v-icon size="32" class="agent-bot">mdi-robot-outline</v-icon>
                    <div class="pulse-wave w1"></div>
                    <div class="pulse-wave w2"></div>
                  </div>
                </template>
              </div>

              <!-- Content Area -->
              <div class="qs-feature-content">
                <div class="qs-feature-head">
                  <v-icon size="20" class="qs-feature-icon">{{ feature.icon }}</v-icon>
                  <h3 class="qs-feature-name">{{ feature.title }}</h3>
                </div>
                <p class="qs-feature-desc">{{ feature.description }}</p>
                <span class="qs-feature-cta">
                  立即体验
                  <v-icon size="12">mdi-arrow-right</v-icon>
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useTheme } from 'vuetify'
import { prepare, layout } from '@chenglou/pretext'
import dynamicLoadingSvg from '../assets/load.svg'
import titleSrc from '../assets/title.svg'
import titleNSrc from '../assets/title-night.svg'
import { appHealthCheck, fmHealthCheck } from '../service/api'
import {
  isGitUrl as _isGitUrl,
  buildHandoff,
  isValidHandoffInput,
  writeHandoff
} from '../utils/quickstartHandoff'

const router = useRouter()
const theme = useTheme()
const loading = ref(true)
const activeStep = ref(0)
const heroRef = ref(null)
const matrixCanvas = ref(null)
let matrixInstance = null

// ── Hub: 动作中心 state ─────────────────────────────
// 环境合约（'ok' | 'warn' | 'error' | 'unknown'）
const envStatus = ref({
  app: 'unknown',
  fm: 'unknown',
  git: 'unknown'
})
const aiReady = ref(false) // 是否已配置 AI 模型
const hasEnvIssue = computed(() =>
  Object.values(envStatus.value).some((s) => s === 'error' || s === 'warn')
)

// 入料口
const isDragging = ref(false)
const urlInput = ref('')
const localPath = ref('')
const clipboardHint = ref('')

// 复用 utils/quickstartHandoff.isGitUrl，覆盖 HTTP/HTTPS/SSH/git@ 四种形态
const isGitUrl = _isGitUrl

const hasInput = computed(() => isValidHandoffInput({ localPath: localPath.value, urlInput: urlInput.value }))
const inputDisplay = computed(() => {
  if (localPath.value) return `本地：${localPath.value}`
  if (urlInput.value) return `URL：${urlInput.value}`
  return ''
})

// 速度档位
const selectedMode = ref('quick') // quick | community | full
const indexModes = computed(() => [
  {
    key: 'quick',
    title: '🚀 快速浏览',
    eta: '~ 10 秒',
    hint: '不索引，立刻看到目录结构与体量。适合临时浏览、第一次接触一个仓库。',
    icon: 'mdi-flash',
    disabled: false
  },
  {
    key: 'community',
    title: '🌐 用社区索引',
    eta: '~ 15 秒',
    hint: '从 GitHave 门户下载已有的索引，秒级获得 AI 能力。',
    icon: 'mdi-cloud-download-outline',
    tag: communityIndexAvailable.value ? '门户已收录' : '此仓库暂未收录',
    disabled: !communityIndexAvailable.value
  },
  {
    key: 'full',
    title: '🧠 全量 AI 索引',
    eta: '~ 3-8 分钟',
    hint: '深度搜索、跨函数调用图、AI 报告等高阶功能必选；后台跑，可继续浏览。',
    icon: 'mdi-brain',
    disabled: false
  }
])

// 社区索引可用性（先做静态：URL 形态时 = true，本地路径无法预判 = false）
// 后续真正接入 GitHave 门户查询接口
const communityIndexAvailable = computed(() => {
  if (urlInput.value && isGitUrl(urlInput.value)) return true
  return false
})

const canStart = computed(() => hasInput.value)
const ctaLabel = computed(() => {
  if (!hasInput.value) return '先选一个仓库'
  const eta = indexModes.value.find((m) => m.key === selectedMode.value)?.eta || ''
  if (selectedMode.value === 'full') return `开始索引并通知我（${eta}）`
  if (selectedMode.value === 'community') return `从社区下载并进入（${eta}）`
  return `一键开始 · ${eta} 后看到结构`
})

function envClassFor(state) {
  return {
    'qs-env-chip--ok': state === 'ok',
    'qs-env-chip--warn': state === 'warn',
    'qs-env-chip--error': state === 'error',
    'qs-env-chip--pending': state === 'unknown'
  }
}
function envIconFor(state) {
  if (state === 'ok') return 'mdi-check-circle'
  if (state === 'warn') return 'mdi-alert-circle-outline'
  if (state === 'error') return 'mdi-close-circle'
  return 'mdi-progress-clock'
}
function envHintFor(key) {
  const map = {
    app: '核心服务（app）：负责 Git/AI 协议、扫描调度等',
    fm: '索引服务（fm_http）：负责函数级索引与代码 RAG',
    git: 'Git 命令行：clone / 提交分析需要'
  }
  return map[key] || ''
}

async function refreshEnvStatus() {
  // axios interceptor 可能把 response 解包成裸 data，所以只用「Promise resolve / reject」判定
  const [appResp, fmResp] = await Promise.allSettled([appHealthCheck(), fmHealthCheck()])
  envStatus.value.app = appResp.status === 'fulfilled' ? 'ok' : 'warn'
  envStatus.value.fm = fmResp.status === 'fulfilled' ? 'ok' : 'warn'
  // Git 检测：保守乐观（v2 后续接主进程 git --version 真实检测）
  envStatus.value.git = 'ok'
  // AI 检测：先用 localStorage 标志位（真实接入待后续）
  try {
    aiReady.value = !!localStorage.getItem('githave_model_ready')
  } catch {
    aiReady.value = false
  }
}

// 拖拽：取 e.dataTransfer.files 第一个 entry 的本地路径。
// Electron 32+ 不再给 File 注入 .path 属性，必须经 preload 暴露的 webUtils.getPathForFile。
// 同时容错：不在 Electron 环境（浏览器调试）时 fall back 到 f.path（旧版）/ 提示用户。
function onDropFolder(e) {
  isDragging.value = false
  const files = e?.dataTransfer?.files
  if (!files || !files.length) return
  const f = files[0]
  let p = ''
  // 优先 preload 桥接的 getPathForFile
  if (window?.electron?.getPathForFile) {
    try {
      p = window.electron.getPathForFile(f) || ''
    } catch (err) {
      console.warn('[QuickStart] getPathForFile 失败:', err)
    }
  }
  // Fallback：旧 Electron / 测试场景
  if (!p && typeof f?.path === 'string') p = f.path
  if (!p) {
    console.warn('[QuickStart] 无法从 drop 事件取得本地路径，请改用「选择本地文件夹」按钮')
    return
  }
  localPath.value = p
  urlInput.value = ''
}

async function pickLocalFolder() {
  if (!window.electron?.openDirectory) return
  try {
    const result = await window.electron.openDirectory({
      title: '选择本地 Git 仓库',
      properties: ['openDirectory']
    })
    // result 可能是 string 或 { filePaths: [...] } 或 undefined
    const picked = Array.isArray(result?.filePaths)
      ? result.filePaths[0]
      : typeof result === 'string'
        ? result
        : ''
    if (picked) {
      localPath.value = picked
      urlInput.value = ''
    }
  } catch (err) {
    console.warn('[QuickStart] 选择文件夹失败:', err)
  }
}

function onUrlPaste(e) {
  // 粘贴时清掉 localPath 以避免歧义
  const text = e?.clipboardData?.getData('text') || ''
  if (isGitUrl(text)) {
    localPath.value = ''
  }
}
function onUrlInput() {
  if (urlInput.value) localPath.value = ''
}
function resetInput() {
  localPath.value = ''
  urlInput.value = ''
}

// 剪贴板嗅探（一次性，进入页面时检测）
async function sniffClipboard() {
  if (!navigator?.clipboard?.readText) return
  try {
    const text = (await navigator.clipboard.readText()) || ''
    if (text && isGitUrl(text)) {
      clipboardHint.value = text.length > 60 ? text.slice(0, 60) + '…' : text
    }
  } catch {
    // 用户未授权读剪贴板，静默忽略
  }
}
function useClipboardHint() {
  if (!clipboardHint.value) return
  // 还原完整 URL：如果是截断的，重新读一次
  if (navigator?.clipboard?.readText) {
    navigator.clipboard
      .readText()
      .then((text) => {
        if (text && isGitUrl(text)) {
          urlInput.value = text.trim()
          localPath.value = ''
        }
      })
      .catch(() => {
        urlInput.value = clipboardHint.value
      })
  } else {
    urlInput.value = clipboardHint.value
  }
  clipboardHint.value = ''
}

const DEMO_REPO_URL = 'https://github.com/cloudwego/eino'
function useDemoRepo() {
  urlInput.value = DEMO_REPO_URL
  localPath.value = ''
  selectedMode.value = 'community' // 示例仓库假定门户已收录
  nextTick(() => {
    document.getElementById('hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function scrollToHub() {
  document.getElementById('hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function startNow() {
  if (!canStart.value) return
  // 构造 handoff payload（统一走 utils/quickstartHandoff，避免协议字段不对齐）
  const payload = buildHandoff({
    localPath: localPath.value,
    urlInput: urlInput.value,
    mode: selectedMode.value
  })
  if (!payload) {
    console.warn('[QuickStart] startNow 无有效输入，跳过')
    return
  }
  writeHandoff(payload)
  // 路由决策：
  //   local + quick → 直接进空间透镜（最快 aha）
  //   其他（含所有 URL）→ 进 /repo 中转（clone 后再走下一步）
  const target = payload.kind === 'local' && payload.mode === 'quick' ? '/space' : '/repo'
  jumpToRoute(target)
}

// ── Hero 3D Parallax Integration ──
// GPU-optimized: rAF-throttled, direct style write (no Vue reactivity per move),
// scoped to .qs-hero element to cut mousemove frequency by >70% vs window-level.
const heroMouseX = ref(0)
const heroMouseY = ref(0)
const heroParallaxStyle = computed(() => {
  const tiltX = -heroMouseY.value * 24
  const tiltY = heroMouseX.value * 24
  return {
    transform: `perspective(1000px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`,
    transformStyle: 'preserve-3d',
    transition: 'transform 0.1s cubic-bezier(0.25, 0.46, 0.45, 0.94)'
  }
})

let parallaxRafId = 0
let pendingMouseX = 0
let pendingMouseY = 0
const onWindowMouseMove = (e) => {
  pendingMouseX = (e.clientX / window.innerWidth) - 0.5
  pendingMouseY = (e.clientY / window.innerHeight) - 0.5
  if (parallaxRafId) return
  parallaxRafId = requestAnimationFrame(() => {
    heroMouseX.value = pendingMouseX
    heroMouseY.value = pendingMouseY
    parallaxRafId = 0
  })
}

// ─────────────────────────────────────────────────────────────────────
// Pretext Kinetic Matrix Engine
// Pure Canvas 2D + @chenglou/pretext text layout
// ─────────────────────────────────────────────────────────────────────

// Data pool: agent thought chains, code snippets, analysis logs
const MATRIX_SNIPPETS = [
  // Agent CoT streams
  '✨ Analyzing repository structure... scanning 1,247 files across 89 modules',
  '🧠 Building AST for /src/core/engine.go — found 34 exported functions',
  '🔍 Deep search: "authentication middleware" → 3 exact matches, 12 semantic hits',
  '📊 Code complexity score: 7.2/10 — recommend extracting helper functions',
  '⚡ Index build complete: 4,891 symbols indexed in 2.3s',
  '🚀 Agent task: Generate unit tests for UserService.CreateUser()',
  '📝 Generating documentation for package auth/jwt...',
  '🔗 Dependency graph: 23 internal → 7 external packages',
  '✅ Commit review: feat(api): add rate limiting middleware — LGTM',
  '📁 File analysis: main.go imports 12 packages, 3 unused detected',
  // Code fragments
  'func (s *Server) HandleRequest(ctx context.Context, req *Request) (*Response, error) {',
  'const useCodeIndex = (repoId: string) => { return useSWR(`/api/index/${repoId}`) }',
  'class SemanticSearchEngine:\n    def __init__(self, model, tokenizer):\n        self.model = model',
  'SELECT f.name, f.complexity FROM functions f WHERE f.repo_id = $1 ORDER BY f.lines DESC',
  'export interface CodeNode { id: string; type: NodeType; children: CodeNode[]; metadata: Record<string, unknown> }',
  '/// GitHave AI — Deep understanding of your codebase',
  'impl IndexBuilder { pub fn build(&mut self, path: &Path) -> Result<Index> { /* ... */ } }',
  'FROM golang:1.22-alpine AS builder\nWORKDIR /app\nCOPY go.mod go.sum ./',
  '#[derive(Debug, Clone)] struct CommitInfo { hash: String, message: String, author: String }',
  'message CodeAnalysis { string file_path = 1; repeated FunctionSig functions = 2; }',
  // Status & metrics
  '⏱ Throughput: 12,400 tokens/s | Latency p99: 42ms',
  '📦 Bundle analysis: 847KB gzipped → recommend code splitting',
  '🌐 Supported languages: Go, TypeScript, Python, Rust, Java, C++, SQL',
  '🔒 Security scan: 0 critical, 2 moderate, 5 low severity issues',
  '📈 Repository health: 94/100 — excellent test coverage (87%)',
  '🤖 Agent queue: 3 active tasks, 7 pending, 142 completed today',
  '🎯 Semantic similarity: cosine=0.94 between auth.go and middleware.go',
  '💬 Review comment: Consider using sync.Pool for buffer reuse in hot path',
  '🏷️ Tags: v2.1.0-beta.3 → 142 commits since v2.0.0',
  '⚙️ Config: model=deepseek-v3 | temperature=0.1 | max_tokens=8192',
]

function initPretextMatrix(canvas, isDark) {
  const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true })
  if (!ctx) return null

  // GPU optimization: cap DPR at 1.25 (was 2) — Canvas pixel count drops ~62%
  // on Retina displays with negligible visual difference for soft text bubbles.
  const dpr = Math.min(window.devicePixelRatio || 1, 1.25)

  // Sizing
  let viewW = 0
  let viewH = 0
  const updateSize = () => {
    const rect = canvas.parentElement.getBoundingClientRect()
    viewW = rect.width
    viewH = rect.height
    canvas.width = rect.width * dpr
    canvas.height = rect.height * dpr
    canvas.style.width = rect.width + 'px'
    canvas.style.height = rect.height + 'px'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  updateSize()
  // Debounced resize to avoid thrashing the canvas during window drag
  let resizeTimer = 0
  const onResize = () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(updateSize, 150)
  }
  window.addEventListener('resize', onResize)

  // Prepare all text snippets via Pretext engine
  const FONT_BODY = '12px "SF Mono", "Fira Code", "Cascadia Code", Menlo, Monaco, monospace'
  const FONT_LABEL = '10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
  
  const preparedTexts = MATRIX_SNIPPETS.map(text => {
    try {
      return { text, prepared: prepare(text, FONT_BODY) }
    } catch (e) {
      // Fallback: skip prepare if it fails on this environment
      return { text, prepared: null }
    }
  })

  // Generate bubble grid
  const COLS = 5
  const COL_WIDTH = 280
  const BUBBLE_PAD_X = 14
  const BUBBLE_PAD_Y = 10
  const LINE_HEIGHT = 17
  const GAP_Y = 16
  const TOTAL_WIDTH = COLS * (COL_WIDTH + GAP_Y)

  // Each bubble: { col, x, y, width, textLines, height, speed, opacity, hue }
  const bubbles = []
  const HUE_PALETTE = isDark
    ? [210, 230, 260, 190, 280] // cool blues, purples, cyans
    : [215, 225, 240, 200, 250]

  for (let col = 0; col < COLS; col++) {
    // GPU optimization: 4-6 bubbles per column (was 8-11). Total bubbles drop
    // from ~45 to ~25; per-frame fill/text calls roughly halved.
    const numBubbles = 4 + Math.floor(Math.random() * 3)
    let cursorY = -Math.random() * 600 // stagger start
    for (let i = 0; i < numBubbles; i++) {
      const snippet = preparedTexts[Math.floor(Math.random() * preparedTexts.length)]
      const bubbleWidth = COL_WIDTH - 2 * BUBBLE_PAD_X
      
      // Use Pretext layout engine for line breaking
      let lines = []
      if (snippet.prepared) {
        try {
          const result = layout(snippet.prepared, bubbleWidth)
          lines = result.lines.map(l => l.text)
        } catch (e) {
          // Fallback: manual line breaking
          lines = manualWrap(snippet.text, bubbleWidth, ctx, FONT_BODY)
        }
      } else {
        lines = manualWrap(snippet.text, bubbleWidth, ctx, FONT_BODY)
      }

      const textH = lines.length * LINE_HEIGHT
      const bubbleH = textH + BUBBLE_PAD_Y * 2

      bubbles.push({
        col,
        x: col * (COL_WIDTH + GAP_Y),
        y: cursorY,
        width: COL_WIDTH,
        lines,
        height: bubbleH,
        speed: 0.15 + Math.random() * 0.25, // px per frame
        opacity: 0.25 + Math.random() * 0.35,
        hue: HUE_PALETTE[col % HUE_PALETTE.length],
        saturation: 20 + Math.random() * 30,
      })

      cursorY += bubbleH + GAP_Y
    }
  }

  // Manual fallback line wrapper
  function manualWrap(text, maxW, context, font) {
    context.font = font
    const words = text.split(/( )/)
    const result = []
    let line = ''
    for (const word of words) {
      const test = line + word
      if (context.measureText(test).width > maxW && line.length > 0) {
        result.push(line)
        line = word.trimStart()
      } else {
        line = test
      }
    }
    if (line) result.push(line)
    return result.length ? result : [text]
  }

  // Mouse interaction state
  const mouse = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 }
  const onMouseMove = (e) => {
    const rect = canvas.getBoundingClientRect()
    mouse.targetX = (e.clientX - rect.left) / rect.width
    mouse.targetY = (e.clientY - rect.top) / rect.height
  }
  canvas.parentElement.addEventListener('mousemove', onMouseMove)

  // Animation
  // GPU optimization:
  //   - 30fps cap (was 60fps): halves draw calls without visible difference
  //     for soft drifting backgrounds.
  //   - Visibility-gated: pauses entirely when canvas leaves viewport,
  //     when the document tab is hidden, or when window loses focus.
  let animId = 0
  let lastFrameTime = 0
  const FRAME_INTERVAL = 1000 / 30
  let isVisible = true
  let isDocVisible = !document.hidden

  // Reuse Path2D-style commands inline; skip ctx.save/restore (expensive
  // state-stack churn) and avoid per-bubble stroke (drops one GPU pass per bubble).
  function drawBubble(b, viewW, viewH, parallaxX, parallaxY) {
    const depth = (b.col - COLS / 2) / COLS
    const px = b.x + parallaxX * depth * 60
    const py = b.y + parallaxY * depth * 30

    // Frustum culling
    if (py + b.height < -50 || py > viewH + 50) return
    if (px + b.width < -50 || px > viewW + 50) return

    const lightness = isDark ? 18 : 95
    ctx.globalAlpha = b.opacity
    ctx.fillStyle = `hsla(${b.hue}, ${b.saturation}%, ${lightness}%, 0.6)`

    const r = 8
    ctx.beginPath()
    ctx.moveTo(px + r, py)
    ctx.lineTo(px + b.width - r, py)
    ctx.quadraticCurveTo(px + b.width, py, px + b.width, py + r)
    ctx.lineTo(px + b.width, py + b.height - r)
    ctx.quadraticCurveTo(px + b.width, py + b.height, px + b.width - r, py + b.height)
    ctx.lineTo(px + r, py + b.height)
    ctx.quadraticCurveTo(px, py + b.height, px, py + b.height - r)
    ctx.lineTo(px, py + r)
    ctx.quadraticCurveTo(px, py, px + r, py)
    ctx.closePath()
    ctx.fill()

    // Text fill — font is set once per frame (see animate), not per bubble
    ctx.fillStyle = isDark
      ? `hsla(${b.hue}, 40%, 70%, 0.85)`
      : `hsla(${b.hue}, 30%, 35%, 0.8)`
    for (let i = 0; i < b.lines.length; i++) {
      ctx.fillText(b.lines[i], px + BUBBLE_PAD_X, py + BUBBLE_PAD_Y + i * LINE_HEIGHT)
    }
  }

  function animate(now) {
    animId = requestAnimationFrame(animate)
    if (!isVisible || !isDocVisible) return
    if (now - lastFrameTime < FRAME_INTERVAL) return
    // Account for jitter so motion stays linear at 30fps
    lastFrameTime = now - ((now - lastFrameTime) % FRAME_INTERVAL)

    const w = viewW
    const h = viewH

    // Clear
    ctx.clearRect(0, 0, w, h)

    // Smooth mouse lerp
    mouse.x += (mouse.targetX - mouse.x) * 0.04
    mouse.y += (mouse.targetY - mouse.y) * 0.04

    // Center the grid (translate instead of save/restore + translate)
    const offsetX = (w - TOTAL_WIDTH) / 2
    ctx.translate(offsetX, 0)

    // Set font once per frame, not per bubble
    ctx.font = FONT_BODY
    ctx.textBaseline = 'top'

    const parallaxX = (mouse.x - 0.5) * 2
    const parallaxY = (mouse.y - 0.5) * 2

    // Update and draw bubbles
    for (const b of bubbles) {
      // Scroll upward continuously
      b.y -= b.speed

      // Recycle: when a bubble scrolls fully above the viewport, reset below
      if (b.y + b.height < -100) {
        // Find the lowest bubble in this column
        let maxY = 0
        for (const other of bubbles) {
          if (other.col === b.col && other !== b) {
            maxY = Math.max(maxY, other.y + other.height)
          }
        }
        b.y = maxY + GAP_Y + Math.random() * 40

        // Optionally swap text content for freshness
        const newSnippet = preparedTexts[Math.floor(Math.random() * preparedTexts.length)]
        if (newSnippet.prepared) {
          try {
            const result = layout(newSnippet.prepared, b.width - 2 * BUBBLE_PAD_X)
            b.lines = result.lines.map(l => l.text)
          } catch (e) {
            b.lines = manualWrap(newSnippet.text, b.width - 2 * BUBBLE_PAD_X, ctx, FONT_BODY)
          }
        } else {
          b.lines = manualWrap(newSnippet.text, b.width - 2 * BUBBLE_PAD_X, ctx, FONT_BODY)
        }
        const textH = b.lines.length * LINE_HEIGHT
        b.height = textH + BUBBLE_PAD_Y * 2
      }

      drawBubble(b, w, h, parallaxX, parallaxY)
    }

    // Reset translation for next frame (cheaper than save/restore)
    ctx.translate(-offsetX, 0)
  }

  // Visibility gating
  const observer = new IntersectionObserver(
    (entries) => { isVisible = entries[0]?.isIntersecting ?? true },
    { threshold: 0 }
  )
  observer.observe(canvas)

  const onVisibilityChange = () => { isDocVisible = !document.hidden }
  document.addEventListener('visibilitychange', onVisibilityChange)

  // Respect user reduced-motion preference: render one static frame then stop
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduceMotion) {
    animate(performance.now())
    // Single render pass, no rAF loop
  } else {
    animId = requestAnimationFrame(animate)
  }

  return {
    destroy: () => {
      if (animId) cancelAnimationFrame(animId)
      if (resizeTimer) clearTimeout(resizeTimer)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      observer.disconnect()
      canvas.parentElement?.removeEventListener('mousemove', onMouseMove)
    }
  }
}

// Theme-aware logo
const logoSrc = computed(() => {
  return theme.global.current.value.dark ? titleNSrc : titleSrc
})

// Demo links for clipboard import
const demoLinks = ref([
  {
    url: 'https://github.com/cloudwego/eino',
    description: 'CloudWeGo Eino - Enterprise AI Framework'
  },
  {
    url: 'https://github.com/tree-sitter/go-tree-sitter',
    description: 'go-tree-sitter - Efficient syntax parser'
  }
])

// Computed: current sub-step description
const currentSubDescription = computed(() => {
  const step = steps.value[activeStep.value]
  return step?.selectedSubStep?.description || ''
})

// Steps data
const steps = ref([
  {
    title: '选择AI模型',
    icon: 'mdi-brain',
    route: '/model',
    buttonText: '配置模型',
    subSteps: [
      { title: '本地模型', description: '使用Ollama等本地模型，数据更安全', icon: 'mdi-server' },
      { title: '云端模型', description: '自由搭配使用OpenAI、Qwen等供应商的顶尖模型', icon: 'mdi-cloud' },
      { title: 'GitHave AI', description: '使用 GitHave 官方模型，登录即赠送1万tokens，免费试用全部AI功能', icon: 'mdi-currency-usd' }
    ],
    selectedSubStep: null
  },
  {
    title: '导入项目仓库',
    icon: 'mdi-source-repository',
    route: '/repo',
    buttonText: '导入仓库',
    subSteps: [
      { title: '本地导入', description: '从本地文件夹选择已有的Git仓库', icon: 'mdi-folder-open' },
      { title: '链接导入', description: '手动输入GitHub、GitLab等仓库链接', icon: 'mdi-link' },
      { title: '剪切板导入', description: '复制GitHub/GitLab链接，自动检测并导入', icon: 'mdi-clipboard-text' }
    ],
    selectedSubStep: null
  },
  {
    title: '构建代码索引',
    icon: 'mdi-database-search',
    route: '/scan',
    buttonText: '构建索引',
    optional: true,
    subSteps: [
      { title: 'AI索引', description: '使用AI技术深度理解代码结构和语义', icon: 'mdi-brain' },
      { title: '函数级扫描', description: '精确到函数级别的代码分析和索引', icon: 'mdi-function' },
      { title: '社区索引', description: '导入社区共享的高质量索引数据', icon: 'mdi-account-group' }
    ],
    selectedSubStep: null
  },
  {
    title: '开始探索',
    icon: 'mdi-rocket-launch',
    branches: [
      { title: '空间透镜', icon: 'mdi-telescope', value: '/space' },
      { title: '深度搜索', icon: 'mdi-book-search', value: '/search' },
      { title: '文件枢纽', icon: 'mdi-file-document-outline', value: '/report' },
      { title: '脉络感知', icon: 'mdi-sitemap-outline', value: '/module-graphs' },
      { title: '提交审查', icon: 'mdi-source-commit', value: '/commits/history' },
      { title: '代码视窗', icon: 'mdi-code-braces', value: '/finder' }
    ]
  }
])

// Feature showcase data (simplified — no emoji, no 10-item lists)
const aiFeatures = ref([
  {
    id: 'space',
    title: '空间透镜',
    description: '可视化代码仓库结构，通过多级饼图和智能索引提供深度代码洞察',
    icon: 'mdi-telescope',
    route: '/space'
  },
  {
    id: 'search',
    title: '深度搜索',
    description: '基于AI增强的智能代码搜索，支持自然语言查询和多模式检索',
    icon: 'mdi-book-search',
    route: '/search'
  },
  {
    id: 'graph',
    title: '脉络感知',
    description: '网络结构、目录树、旭日图等多种视图展示代码模块关系',
    icon: 'mdi-sitemap-outline',
    route: '/module-graphs'
  },
  {
    id: 'report',
    title: '文件枢纽',
    description: '集中管理所有AI生成的分析报告、图表和研究成果',
    icon: 'mdi-file-document-outline',
    route: '/report'
  },
  {
    id: 'commit',
    title: '提交审查',
    description: '全方位Git提交记录分析，提供智能代码审查和开发统计',
    icon: 'mdi-source-commit',
    route: '/commits/history'
  },
  {
    id: 'finder',
    title: '代码视窗',
    description: '强大的代码浏览工具，支持多种文件格式在线查看',
    icon: 'mdi-code-braces',
    route: '/finder'
  },
  {
    id: 'model',
    title: '模型管理',
    description: '本地模型部署和云端API配置的一站式解决方案',
    icon: 'mdi-brain',
    route: '/model'
  },
  {
    id: 'index',
    title: '智能索引',
    description: 'AI驱动的代码索引构建，提供函数级别的智能检索',
    icon: 'mdi-database-search',
    route: '/scan'
  },
  {
    id: 'agent',
    title: '智能体中心',
    description: '自动化任务配置和工作流管理，企业微信推送',
    icon: 'mdi-robot-outline',
    route: '/agent'
  }
])

// ── Methods ──

function selectSubStep(step, subStep) {
  step.selectedSubStep = subStep
}

async function jumpToRoute(route) {
  console.log('[QuickStart] Navigate to:', route)
  if (!route) return

  if (route === '/ide') {
    const url = `${window.location.origin}/#${route}`
    await window.electron.openNewWindowIDE(url)
    return
  }

  if (route === '/onboarding') {
    localStorage.removeItem('onboarding_completed')
    localStorage.removeItem('index_service_started')
    router.push(route).catch((err) => {
      if (err.name !== 'NavigationDuplicated') console.error(err)
    })
    return
  }

  // Open as new tab
  try {
    const event = new CustomEvent('addNewTab', {
      detail: { route, title: getRouteTitle(route) }
    })
    window.dispatchEvent(event)
  } catch (error) {
    console.error('[QuickStart] Tab creation failed, fallback to router:', error)
    router.push(route).catch((err) => {
      if (err.name !== 'NavigationDuplicated') console.error(err)
    })
  }
}

function copyDemoLink(url) {
  navigator.clipboard.writeText(url)
    .then(() => console.log('[QuickStart] Link copied:', url))
    .catch((err) => console.error('[QuickStart] Copy failed:', err))
}

function scrollToSteps() {
  document.getElementById('steps-section')?.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  })
}

function getRouteTitle(route) {
  const map = {
    '/space': '空间透镜', '/search': '深度搜索', '/report': '文件枢纽',
    '/module-graphs': '脉络感知', '/commits/history': '提交审查',
    '/finder': '代码视窗', '/sender': '推送机器人', '/model': '模型管理',
    '/scan': '智能索引', '/agent': '智能体中心', '/repo': '项目仓库'
  }
  return map[route] || route
}

// ── Scroll Reveal (IntersectionObserver) ──
let observer = null

function initScrollReveal() {
  observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible')
          observer.unobserve(entry.target)
          
          // Crucial: remove inline transition/animation timing after entrance
          // to prevent it from permanently breaking snappy hover interactions
          setTimeout(() => {
            entry.target.style.transitionDelay = ''
            entry.target.style.transitionDuration = ''
            entry.target.style.animationDelay = ''
          }, 1500)
        }
      })
    },
    { threshold: 0.1, rootMargin: '0px 0px -40px 0px' }
  )

  let cardIndex = 0
  document.querySelectorAll('.gh-reveal').forEach((el, i) => {
    // Custom staggered slow "deal" effect for step cards using CSS animations
    if (el.classList.contains('qs-step-col')) {
      el.style.animationDelay = `${cardIndex * 150}ms`
      cardIndex++
    } else {
      el.style.transitionDelay = `${Math.min(i * 50, 300)}ms`
    }
    observer.observe(el)
  })
}

// ── Lifecycle ──

let heroParallaxEl = null
const onHeroLeave = () => {
  pendingMouseX = 0
  pendingMouseY = 0
  if (!parallaxRafId) {
    parallaxRafId = requestAnimationFrame(() => {
      heroMouseX.value = 0
      heroMouseY.value = 0
      parallaxRafId = 0
    })
  }
}

onMounted(() => {
  // Select first sub-step for each step
  steps.value.forEach((step) => {
    if (step.subSteps?.length) {
      selectSubStep(step, step.subSteps[0])
    }
  })

  // Hub: 异步刷新环境合约 + 嗅探剪贴板
  refreshEnvStatus()
  sniffClipboard()

  // Loading simulation
  setTimeout(() => {
    loading.value = false
    nextTick(() => {
      initScrollReveal()
      // Initialize the Pretext Matrix canvas engine
      if (matrixCanvas.value) {
        matrixInstance = initPretextMatrix(matrixCanvas.value, theme.global.current.value.dark)
      }
      // Scope parallax mousemove to the hero region (was window).
      // Hero is ~80vh: cuts mousemove events ~50% and stops entirely once
      // the user scrolls past the hero.
      heroParallaxEl = heroRef.value?.parentElement || document.querySelector('.qs-hero')
      if (heroParallaxEl) {
        heroParallaxEl.addEventListener('mousemove', onWindowMouseMove, { passive: true })
        heroParallaxEl.addEventListener('mouseleave', onHeroLeave)
      }
    })
  }, 600)
})

onUnmounted(() => {
  if (heroParallaxEl) {
    heroParallaxEl.removeEventListener('mousemove', onWindowMouseMove)
    heroParallaxEl.removeEventListener('mouseleave', onHeroLeave)
    heroParallaxEl = null
  }
  if (parallaxRafId) {
    cancelAnimationFrame(parallaxRafId)
    parallaxRafId = 0
  }
  observer?.disconnect()
  if (matrixInstance) {
    matrixInstance.destroy()
  }
})
</script>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=ZCOOL+XiaoWei&display=swap');

/* ============================================================
 * QuickStartTimeline — Apple / Linear / Anthropic aesthetic
 * 100% design-token based. No hardcoded colors or gradients.
 * ============================================================ */

/* ── Page Shell ── */
.qs-page {
  height: 100vh;
  background: var(--gh-bg-0);
  color: var(--gh-text-1);
  font-family: var(--gh-font-sans);
  overflow-x: hidden;
  overflow-y: auto;
}

.qs-loading {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100vh;
}

.qs-loading-img {
  width: 64px;
  height: 64px;
  opacity: 0.6;
}

.qs-content {
  width: 100%;
}

/* ── Scroll Reveal ── */
.gh-reveal {
  opacity: 0;
  transform: translateY(16px);
  transition:
    opacity var(--gh-duration-entrance) var(--gh-ease-snappy),
    transform var(--gh-duration-entrance) var(--gh-ease-snappy);
}

.gh-reveal.visible {
  opacity: 1;
  transform: translateY(0);
}

/* ── Remotion-style playful overshoot for features ── */
.gh-feature.gh-reveal {
  transform: translateY(40px) scale(0.85);
  transition:
    opacity 0.6s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1); /* playful overshoot */
}

.gh-feature.gh-reveal.visible {
  transform: translateY(0) scale(1);
}

/* ── Section Shared ── */
.qs-section-inner {
  max-width: 1080px;
  margin: 0 auto;
  padding: 0 var(--gh-space-6);
}

.qs-section-title {
  font-size: var(--gh-text-xl);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-10) 0;
  letter-spacing: -0.02em;
}

/* ══════════════════════════════════════════════
 * Hero WebGL Cinematic
 * Uses Glass/Refraction overlay to blend DOM text with Three.js Cosmos
 * ══════════════════════════════════════════════ */
.qs-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 80vh;
  padding: var(--gh-space-16) var(--gh-space-6) var(--gh-space-12);
  overflow: hidden;
  background: var(--gh-bg-0);
}

.qs-hero-artwork {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  /* Isolate compositing — descendant repaints don't invalidate page layout */
  contain: layout paint style;
}

.qs-hero-webgl {
  width: 100%;
  height: 100%;
  display: block;
}

.qs-hero-overlay {
  position: absolute;
  inset: 0;
  z-index: 1;
  /* Darken slightly behind text without sharp borders */
  background: radial-gradient(circle at center, rgba(var(--gh-bg-0-rgb), 0.7) 0%, rgba(var(--gh-bg-0-rgb), 0.1) 60%, transparent 100%);
  pointer-events: none;
}

.qs-hero-back {
  position: absolute;
  top: var(--gh-space-5);
  left: var(--gh-space-6);
  display: flex;
  align-items: center;
  gap: var(--gh-space-1);
  /* Slightly heavier tint replaces costly backdrop-filter on the secondary
     control. backdrop-filter forces a full compositing layer over the Canvas
     and burns GPU on every Canvas redraw. */
  background: rgba(var(--gh-text-1-rgb), 0.08);
  border: 1px solid var(--gh-border-subtle);
  padding: 6px 12px;
  border-radius: 20px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-sans);
  cursor: pointer;
  z-index: 10;
  transition: all var(--gh-duration-normal) var(--gh-ease);
}

.qs-hero-back:hover {
  color: var(--gh-text-1);
  background: rgba(var(--gh-text-1-rgb), 0.08);
  border-color: var(--gh-border);
}

.qs-hero-inner {
  position: relative;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  max-width: 680px;

  /* Stripped borders and backgrounds to fuse completely with the Canvas Matrix */
  padding: var(--gh-space-10) var(--gh-space-8);
}

.qs-hero-logo {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  margin-bottom: var(--gh-space-6);
}

.qs-logo-img {
  display: block;
  margin: 0 auto;
  width: 220px;
  max-width: 60vw;
  height: auto;
  object-fit: contain;
  opacity: 0.95;
  filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.1));
}

.qs-hero-title {
  font-family: 'ZCOOL XiaoWei', Georgia, 'Noto Serif SC', serif;
  font-size: clamp(2.4rem, 5vw, 4rem);
  font-weight: 500;
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-4) 0;
  letter-spacing: 0.05em;
  line-height: var(--gh-leading-tight);
  /* Drop shadow halved (32px → 16px) — large blur radii are expensive on every
     compositing pass behind a live Canvas. Visual fusion preserved. */
  text-shadow: 0 4px 16px rgba(var(--gh-bg-0-rgb), 0.85), 0 2px 4px rgba(0, 0, 0, 0.3);
}

.qs-hero-tagline {
  font-size: var(--gh-text-base);
  color: var(--gh-text-2);
  margin: 0 0 var(--gh-space-10) 0;
  line-height: var(--gh-leading-normal);
  font-weight: 400;
  text-shadow: 0 2px 8px rgba(var(--gh-bg-0-rgb), 0.9);
}

.qs-dot {
  color: var(--gh-text-4);
  margin: 0 var(--gh-space-1);
}

.qs-hero-actions {
  display: flex;
  gap: var(--gh-space-3);
  margin-bottom: var(--gh-space-12);
}

/* ── Buttons ── */
.qs-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: 12px 24px;
  border-radius: 12px;
  font-family: var(--gh-font-sans);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  border: none;
  transition:
    transform var(--gh-duration-normal) var(--gh-ease-snappy),
    background var(--gh-duration-normal) var(--gh-ease),
    box-shadow var(--gh-duration-normal) var(--gh-ease),
    border-color var(--gh-duration-normal) var(--gh-ease);
}

.qs-btn:active {
  transform: scale(0.97);
}

.qs-btn-primary {
  background: var(--gh-text-1);
  color: var(--gh-bg-0);
  box-shadow: 0 8px 24px rgba(var(--gh-brand-rgb), 0.15);
}

.qs-btn-primary:hover {
  box-shadow: 0 12px 32px rgba(var(--gh-brand-rgb), 0.25);
  transform: translateY(-2px);
}

.qs-btn-secondary {
  /* Soft secondary button — translucent tint preserves the glass feel
     without backdrop-filter's per-frame compositing cost over the Canvas. */
  background: rgba(var(--gh-text-1-rgb), 0.08);
  color: var(--gh-text-1);
  border: 1px solid var(--gh-border);
}

.qs-btn-secondary:hover {
  background: rgba(var(--gh-text-1-rgb), 0.08);
  border-color: var(--gh-text-3);
  transform: translateY(-2px);
}

.qs-scroll-hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--gh-space-1);
  background: none;
  border: none;
  color: var(--gh-text-4);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-sans);
  cursor: pointer;
  transition: color var(--gh-duration-normal) var(--gh-ease);
  animation: qs-float 2.5s var(--gh-ease-smooth) infinite;
}

.qs-scroll-hint:hover {
  color: var(--gh-text-2);
}

@keyframes qs-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(4px); }
}

/* Reduced motion: kill all decorative loops to spare GPU and respect a11y */
@media (prefers-reduced-motion: reduce) {
  .qs-scroll-hint { animation: none; }
  .qs-hero-inner { transition: none !important; transform: none !important; }
  .gh-reveal, .gh-feature.gh-reveal {
    opacity: 1 !important;
    transform: none !important;
    transition: none !important;
  }
}

/* ============================================================
   Hub: 单一动作中心
   ① 环境合约徽章 ② Dropzone ③ 三档速度卡 ④ 收口 CTA
   ============================================================ */
.qs-hub {
  padding: var(--gh-space-12) 0 var(--gh-space-16);
  background: var(--gh-bg-0);
  border-top: 1px solid var(--gh-border-subtle);
}

/* ① 环境合约徽章一行 */
.qs-env-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gh-space-2);
  margin: 0 auto var(--gh-space-6);
  max-width: 760px;
  padding: 10px 14px;
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: 999px;
  font-size: var(--gh-text-xs);
}
.qs-env-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  font-family: var(--gh-font-sans);
  color: var(--gh-text-3);
  cursor: default;
}
.qs-env-chip--ok { color: var(--gh-success, #10b981); }
.qs-env-chip--warn { color: var(--gh-warn, #d97706); }
.qs-env-chip--error { color: var(--gh-error, #ef4444); }
.qs-env-chip--pending { color: var(--gh-text-4); opacity: 0.7; }
.qs-env-chip--ai {
  cursor: pointer;
  background: rgba(var(--gh-brand-rgb), 0.08);
  color: var(--gh-brand);
}
.qs-env-chip--ai:hover { background: rgba(var(--gh-brand-rgb), 0.15); }
.qs-env-spacer { flex: 1; }
.qs-env-fix {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(217, 119, 6, 0.12);
  border: 1px solid rgba(217, 119, 6, 0.3);
  color: var(--gh-warn, #d97706);
  font-size: var(--gh-text-xs);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.qs-env-fix:hover { background: rgba(217, 119, 6, 0.2); }

/* ② Dropzone */
.qs-dropzone {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: var(--gh-space-4);
  max-width: 760px;
  margin: 0 auto var(--gh-space-6);
  padding: 24px;
  background: var(--gh-bg-1);
  border: 2px dashed var(--gh-border);
  border-radius: 16px;
  transition:
    border-color var(--gh-duration-normal) var(--gh-ease),
    background var(--gh-duration-normal) var(--gh-ease),
    transform var(--gh-duration-normal) var(--gh-ease-snappy);
}
.qs-dropzone--hover {
  border-color: var(--gh-brand);
  background: rgba(var(--gh-brand-rgb), 0.04);
  transform: scale(1.005);
}
.qs-dropzone--ready {
  border-style: solid;
  border-color: var(--gh-success, #10b981);
  background: rgba(16, 185, 129, 0.05);
}
.qs-dropzone-icon {
  flex-shrink: 0;
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: rgba(var(--gh-text-1-rgb), 0.04);
  color: var(--gh-text-3);
}
.qs-dropzone--ready .qs-dropzone-icon {
  background: rgba(16, 185, 129, 0.12);
  color: var(--gh-success, #10b981);
}
.qs-dropzone-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-3);
}
.qs-dropzone-prompt strong,
.qs-dropzone-summary strong {
  display: block;
  font-size: 15px;
  font-weight: 600;
  color: var(--gh-text-1);
  margin-bottom: 2px;
}
.qs-dropzone-prompt span {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
}
.qs-dropzone-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gh-space-2);
}
.qs-dropzone-summary strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.qs-dropzone-reset {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid var(--gh-border);
  background: transparent;
  border-radius: 8px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  cursor: pointer;
}
.qs-dropzone-reset:hover {
  border-color: var(--gh-text-3);
  color: var(--gh-text-1);
}
.qs-dropzone-inputs {
  display: flex;
  align-items: stretch;
  gap: var(--gh-space-2);
}
.qs-dropzone-url {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--gh-border);
  border-radius: 10px;
  background: var(--gh-bg-0);
  color: var(--gh-text-1);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  outline: none;
  transition: border-color var(--gh-duration-fast) var(--gh-ease);
}
.qs-dropzone-url::placeholder { color: var(--gh-text-4); }
.qs-dropzone-url:focus { border-color: var(--gh-brand); }
.qs-dropzone-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 14px;
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border);
  border-radius: 10px;
  color: var(--gh-text-2);
  font-size: var(--gh-text-xs);
  cursor: pointer;
  white-space: nowrap;
}
.qs-dropzone-btn:hover {
  background: var(--gh-bg-3, var(--gh-bg-1));
  color: var(--gh-text-1);
}
.qs-clipboard-hint {
  position: absolute;
  left: 24px;
  right: 24px;
  bottom: -16px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: var(--gh-brand, #6366f1);
  color: #fff;
  border-radius: 999px;
  font-size: var(--gh-text-xs);
  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
}
.qs-clipboard-hint span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.qs-clipboard-use {
  background: rgba(255, 255, 255, 0.2);
  border: none;
  color: #fff;
  font-weight: 600;
  padding: 2px 10px;
  border-radius: 999px;
  cursor: pointer;
  font-size: var(--gh-text-xs);
}
.qs-clipboard-use:hover { background: rgba(255, 255, 255, 0.35); }

.qs-fade-enter-active,
.qs-fade-leave-active { transition: opacity var(--gh-duration-fast) var(--gh-ease); }
.qs-fade-enter-from,
.qs-fade-leave-to { opacity: 0; }

/* ③ 速度档位卡片 */
.qs-modes {
  max-width: 760px;
  margin: 0 auto var(--gh-space-6);
}
.qs-modes-title {
  font-size: var(--gh-text-sm);
  font-weight: 600;
  color: var(--gh-text-2);
  margin: 0 0 var(--gh-space-3);
  text-align: center;
  letter-spacing: 0.04em;
}
.qs-modes-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--gh-space-3);
}
.qs-mode-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  background: var(--gh-bg-1);
  border: 1.5px solid var(--gh-border);
  border-radius: 12px;
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast) var(--gh-ease),
    background var(--gh-duration-fast) var(--gh-ease),
    transform var(--gh-duration-fast) var(--gh-ease-snappy);
}
.qs-mode-card input[type='radio'] {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.qs-mode-card:hover:not(.qs-mode-card--disabled) {
  border-color: var(--gh-text-3);
  transform: translateY(-1px);
}
.qs-mode-card--active {
  border-color: var(--gh-brand);
  background: rgba(var(--gh-brand-rgb), 0.05);
  box-shadow: 0 4px 16px rgba(var(--gh-brand-rgb), 0.1);
}
.qs-mode-card--disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.qs-mode-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.qs-mode-name {
  flex: 1;
  font-size: var(--gh-text-sm);
  font-weight: 600;
  color: var(--gh-text-1);
}
.qs-mode-time {
  font-size: 11px;
  color: var(--gh-text-4);
  font-family: var(--gh-font-mono);
}
.qs-mode-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--gh-text-3);
}
.qs-mode-tag {
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--gh-brand);
  font-weight: 600;
}
.qs-mode-card--disabled .qs-mode-tag { color: var(--gh-text-4); }

/* ④ Hub CTA */
.qs-hub-cta {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--gh-space-3);
}
.qs-btn-jumbo {
  padding: 16px 36px;
  font-size: 15px;
  border-radius: 14px;
  box-shadow: 0 12px 36px rgba(var(--gh-brand-rgb), 0.25);
}
.qs-btn-jumbo:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  box-shadow: none;
  transform: none !important;
}
.qs-hub-cta-demo {
  background: none;
  border: none;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  cursor: pointer;
  padding: 6px;
}
.qs-hub-cta-demo:hover { color: var(--gh-brand); }

/* Hero: bullets （取代旧 tagline） */
.qs-hero-title-em {
  display: inline-block;
  background: linear-gradient(120deg, var(--gh-brand, #6366f1), var(--gh-text-1));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  font-weight: 600;
}
.qs-hero-bullets {
  list-style: none;
  padding: 0;
  margin: 0 0 var(--gh-space-10) 0;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--gh-space-3);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
}
.qs-hero-bullets li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  background: rgba(var(--gh-text-1-rgb), 0.04);
  border-radius: 999px;
  backdrop-filter: blur(4px);
}

/* 响应式：窄屏改纵排 */
@media (max-width: 720px) {
  .qs-modes-grid { grid-template-columns: 1fr; }
  .qs-dropzone { flex-direction: column; align-items: stretch; }
  .qs-dropzone-icon { width: 100%; height: 50px; }
  .qs-dropzone-inputs { flex-direction: column; }
}

/* ── Steps ── */
.qs-steps {
  padding: var(--gh-space-16) 0;
  background: var(--gh-bg-1);
  border-top: 1px solid var(--gh-border-subtle);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.qs-steps-grid {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: var(--gh-space-8) 0;
  perspective: 1000px;
  width: 100%;
}

.qs-step-col {
  position: relative;
  width: 280px;
  min-height: 420px;
  height: auto;
  flex: 0 0 auto;
  padding: var(--gh-space-6) var(--gh-space-5);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-xl);
  cursor: pointer;
  box-shadow: -8px 0 16px rgba(0, 0, 0, 0.04);
  transition:
    transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
    box-shadow 0.3s cubic-bezier(0.16, 1, 0.3, 1),
    background 0.2s ease,
    opacity 0.2s ease,
    filter 0.2s ease,
    z-index 0s 0.3s;
  display: flex;
  flex-direction: column;
}

/* Playing card overlapping logic */
.qs-step-col:not(:first-child) {
  margin-left: -50px;
}

/* Card Dealing Entrance Wait State */
.qs-steps-grid .qs-step-col.gh-reveal:not(.visible) {
  opacity: 0 !important;
  /* NO TRANSFORM HERE so IntersectionObserver can perfectly hit-test its natural bounding box! */
  pointer-events: none;
}

.qs-steps-grid .qs-step-col.gh-reveal.visible {
  /* backwards fill-mode keeps 0% opacity and transform during the animation-delay wait */
  animation: qsDealCard 0.8s cubic-bezier(0.16, 1, 0.3, 1) backwards;
}

@keyframes qsDealCard {
  0% {
    opacity: 0;
    transform: translate3d(-60vw, 50vh, -400px) rotate(-75deg) scale(0.4);
  }
}

/* Stagger rotations and z-index for realism */
.qs-step-col:nth-child(1) { transform: rotate(-2deg); z-index: 1; }
.qs-step-col:nth-child(2) { transform: rotate(1deg) translateY(5px); z-index: 2; }
.qs-step-col:nth-child(3) { transform: rotate(-1deg) translateY(2px); z-index: 3; }
.qs-step-col:nth-child(4) { transform: rotate(3deg) translateY(8px); z-index: 4; }

/* Focus hover effect pulling out */
.qs-steps-grid:hover .qs-step-col:not(:hover) {
  opacity: 0.7;
  filter: blur(1px);
  transform: scale(0.98) translateY(5px) rotate(0deg);
  box-shadow: none;
}

.qs-step-col:hover {
  transform: translateY(-24px) rotate(0deg) scale(1.02);
  z-index: 10 !important;
  box-shadow: 0 24px 48px rgba(0,0,0,0.12), 0 0 0 1px var(--gh-border);
  background: var(--gh-bg-1);
  transition:
    transform 0.2s cubic-bezier(0.25, 0.46, 0.45, 0.94),
    box-shadow 0.2s ease,
    opacity 0.15s ease,
    filter 0.15s ease,
    z-index 0s 0s;
}

.qs-step-col.qs-step-active {
  background: var(--gh-bg-1);
  border-color: var(--gh-brand);
}

.qs-step-head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  margin-bottom: var(--gh-space-4);
}

.qs-step-num {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  font-weight: var(--gh-weight-medium);
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
}

.qs-step-active .qs-step-num {
  background: var(--gh-brand);
  color: #fff;
  border-color: var(--gh-brand);
}

.qs-step-label {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-1);
}

.qs-optional-tag {
  font-size: 10px !important;
  height: 18px !important;
  color: var(--gh-text-3) !important;
  border-color: var(--gh-border) !important;
}

/* Sub-step list */
.qs-sub-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.qs-sub-item-wrap {
  margin-bottom: var(--gh-space-1);
}

.qs-sub-item {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-2) var(--gh-space-3);
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}

.qs-sub-item:hover {
  background: var(--gh-bg-2);
}

.qs-sub-item.qs-sub-active {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
  font-weight: var(--gh-weight-medium);
}

.qs-sub-icon {
  color: inherit;
  opacity: 0.7;
}

/* Branch grid */
.qs-branch-grid {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2);
}

.qs-branch-item {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-2);
  border: 1px solid transparent;
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-sans);
  color: var(--gh-text-2);
  cursor: pointer;
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    border-color var(--gh-duration-fast) var(--gh-ease),
    transform var(--gh-duration-normal) var(--gh-ease-snappy);
}

.qs-branch-item:hover {
  background: var(--gh-brand-subtle);
  border-color: var(--gh-brand);
  color: var(--gh-brand);
}

.qs-branch-item:active {
  transform: scale(0.97);
}

/* Step CTA */
.qs-step-cta {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  margin-top: var(--gh-space-4);
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-text-1);
  color: var(--gh-bg-0);
  border: none;
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
  cursor: pointer;
  transition:
    transform var(--gh-duration-normal) var(--gh-ease-snappy),
    box-shadow var(--gh-duration-normal) var(--gh-ease);
}

.qs-step-cta:hover {
  box-shadow: var(--gh-shadow-sm);
}

.qs-step-cta:active {
  transform: scale(0.97);
}

/* Sub-step description */
.qs-sub-accordion {
  display: grid;
  grid-template-rows: 0fr;
  transition: 
    grid-template-rows var(--gh-duration-normal) var(--gh-ease-snappy),
    opacity var(--gh-duration-normal) var(--gh-ease);
  opacity: 0;
  overflow: hidden;
}

.qs-sub-accordion.expanded {
  grid-template-rows: 1fr;
  opacity: 1;
}

.qs-sub-accordion-inner {
  min-height: 0;
  padding: 0 var(--gh-space-3) var(--gh-space-2) 32px;
  font-size: 11px;
  color: var(--gh-text-3);
  line-height: 1.5;
  display: flex;
  align-items: flex-start;
  gap: var(--gh-space-1);
}

.qs-sub-accordion-inner .v-icon {
  margin-top: 2px;
  flex-shrink: 0;
  color: var(--gh-brand);
}

/* ── Clipboard Import (merged) ── */
.qs-clipboard-section {
  margin-top: var(--gh-space-10);
  padding: var(--gh-space-6);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-lg);
}

.qs-clipboard-head {
  display: flex;
  align-items: flex-start;
  gap: var(--gh-space-3);
  margin-bottom: var(--gh-space-5);
}

.qs-clipboard-icon {
  color: var(--gh-brand);
  margin-top: 2px;
}

.qs-clipboard-title {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-1) 0;
}

.qs-clipboard-desc {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  margin: 0;
  line-height: var(--gh-leading-normal);
}

.qs-clipboard-links {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2);
}

.qs-clip-link {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
}

.qs-clip-url {
  flex: 1;
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  background: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qs-clip-copy {
  flex-shrink: 0;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  padding: var(--gh-space-1);
  border-radius: var(--gh-radius-sm);
  transition: color var(--gh-duration-fast) var(--gh-ease);
}

.qs-clip-copy:hover {
  color: var(--gh-brand);
}

/* ── Features ── */
.qs-features {
  padding: var(--gh-space-16) 0;
}

.qs-features-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--gh-space-5);
}

.qs-feature-card {
  padding: var(--gh-space-1);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-xl);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  transition:
    transform var(--gh-duration-normal) var(--gh-ease-snappy),
    box-shadow var(--gh-duration-normal) var(--gh-ease),
    border-color var(--gh-duration-normal) var(--gh-ease);
}

.qs-feature-card:hover {
  transform: translateY(-4px);
  box-shadow: var(--gh-shadow-lg);
  border-color: var(--gh-border);
}

.qs-feature-card:active {
  transform: scale(0.98);
}

.qs-feature-graphic {
  position: relative;
  height: 140px;
  background: var(--gh-bg-2);
  border-radius: calc(var(--gh-radius-xl) - 4px);
  margin-bottom: var(--gh-space-4);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 1px solid var(--gh-border-subtle);
}

.qs-graphic-glow {
  position: absolute;
  width: 80px;
  height: 80px;
  background: var(--gh-brand);
  filter: blur(40px);
  opacity: 0.15;
  border-radius: 50%;
  animation: float-glow 6s ease-in-out infinite alternate;
}

@keyframes float-glow {
  0% { transform: translate(-20px, -20px) scale(0.8); }
  100% { transform: translate(20px, 20px) scale(1.2); }
}

.qs-feature-content {
  padding: 0 var(--gh-space-4) var(--gh-space-4);
  flex: 1;
  display: flex;
  flex-direction: column;
}

.qs-feature-head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  margin-bottom: var(--gh-space-2);
}

.qs-feature-icon {
  color: var(--gh-text-2);
}

.qs-feature-name {
  font-size: var(--gh-text-base);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0;
}

.qs-feature-desc {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-relaxed);
  margin: 0 0 var(--gh-space-4) 0;
  flex: 1;
}

.qs-feature-cta {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  font-size: var(--gh-text-xs);
  color: var(--gh-brand);
  font-weight: var(--gh-weight-medium);
  transition: gap var(--gh-duration-normal) var(--gh-ease-snappy);
}

.qs-feature-card:hover .qs-feature-cta {
  gap: var(--gh-space-2);
}

/* ── Custom SVG/CSS Loop Animations for Features ── */

/* 1. Space */
.anim-space { position: relative; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; }
.anim-space .ring { position: absolute; border: 1px solid var(--gh-brand-subtle); border-radius: 50%; opacity: 0; animation: radar 3s cubic-bezier(0.16, 1, 0.3, 1) infinite; }
.anim-space .r1 { width: 40px; height: 40px; animation-delay: 0s; }
.anim-space .r2 { width: 40px; height: 40px; animation-delay: 1s; }
.anim-space .r3 { width: 40px; height: 40px; animation-delay: 2s; }
.anim-space .anim-icon { color: var(--gh-brand); z-index: 2; animation: float-icon 4s ease-in-out infinite alternate; }
@keyframes radar { 0% { transform: scale(1); opacity: 1; } 100% { transform: scale(3.5); opacity: 0; } }
@keyframes float-icon { 0% { transform: translateY(-4px); } 100% { transform: translateY(4px); } }

/* 2. Search */
.anim-search { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.anim-search .search-bar { display: flex; align-items: center; background: var(--gh-bg-0); padding: 8px 12px; border-radius: 20px; border: 1px solid var(--gh-border); box-shadow: var(--gh-shadow-sm); width: 120px; }
.anim-search .search-bar .v-icon { color: var(--gh-text-3); margin-right: 8px; }
.anim-search .typing-line { height: 2px; background: var(--gh-text-1); animation: typing 2.5s steps(10, end) infinite; }
@keyframes typing { 0%, 10% { width: 0; opacity: 1; } 40%, 80% { width: 50px; opacity: 1; } 90%, 100% { width: 50px; opacity: 0; } }

/* 3. Graph */
.anim-graph { position: relative; width: 80px; height: 60px; }
.anim-graph .node { position: absolute; width: 10px; height: 10px; background: var(--gh-brand); border-radius: 50%; box-shadow: 0 0 8px var(--gh-brand-subtle); z-index: 2; }
.anim-graph .n1 { top: 0; left: 35px; animation: pulse-node 2s infinite; }
.anim-graph .n2 { bottom: 0; left: 0; animation: pulse-node 2s infinite 0.6s; }
.anim-graph .n3 { bottom: 0; right: 0; animation: pulse-node 2s infinite 1.2s; }
.anim-graph .line { position: absolute; background: var(--gh-border); transform-origin: 0 0; opacity: 0.5; z-index: 1; }
.anim-graph .l1 { top: 7px; left: 38px; width: 44px; height: 2px; transform: rotate(128deg); }
.anim-graph .l2 { top: 7px; left: 42px; width: 44px; height: 2px; transform: rotate(52deg); }
@keyframes pulse-node { 0%, 100% { transform: scale(1); opacity: 0.8; } 50% { transform: scale(1.5); opacity: 1; } }

/* 4. Report */
.anim-report { position: relative; width: 60px; height: 80px; }
.anim-report .doc { position: absolute; width: 44px; height: 56px; background: var(--gh-bg-0); border: 1px solid var(--gh-border); border-radius: 6px; box-shadow: var(--gh-shadow-sm); }
.anim-report .doc1 { top: 15px; left: 8px; z-index: 3; animation: slide-doc1 3s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
.anim-report .doc2 { top: 10px; left: 4px; z-index: 2; background: var(--gh-bg-1); animation: slide-doc2 3s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
.anim-report .doc3 { top: 5px; left: 0px; z-index: 1; background: var(--gh-bg-2); animation: slide-doc3 3s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
@keyframes slide-doc1 { 0%, 80%, 100% { transform: translateY(0); } 20%, 60% { transform: translateY(-12px) translateX(6px) rotate(6deg); } }
@keyframes slide-doc2 { 0%, 80%, 100% { transform: translateY(0); } 25%, 55% { transform: translateY(-6px) translateX(-4px) rotate(-4deg); } }
@keyframes slide-doc3 { 0%, 80%, 100% { transform: translateY(0); } 30%, 50% { transform: translateY(-2px) rotate(2deg); } }

/* 5. Commit */
.anim-commit { position: relative; width: 100px; height: 2px; background: var(--gh-border); display: flex; align-items: center; }
.anim-commit .commit-dot { position: absolute; width: 12px; height: 12px; border-radius: 50%; background: var(--gh-text-1); border: 3px solid var(--gh-bg-1); box-sizing: border-box; }
.anim-commit .d1 { left: 0; }
.anim-commit .d2 { left: 44px; animation: pop-in 2s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
.anim-commit .d3 { right: 0; }
@keyframes pop-in { 0%, 20% { transform: scale(0); opacity: 0; } 40%, 80% { transform: scale(1); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }

/* 6. Finder */
.anim-finder { width: 84px; height: 64px; background: var(--gh-bg-0); border: 1px solid var(--gh-border); border-radius: 6px; padding: 12px; display: flex; flex-direction: column; gap: 8px; justify-content: center; box-shadow: var(--gh-shadow-sm); }
.anim-finder .code-line { height: 4px; border-radius: 2px; background: var(--gh-border-subtle); animation: code-load 2s cubic-bezier(0.16, 1, 0.3, 1) infinite alternate; }
.anim-finder .c1 { width: 80%; animation-delay: 0s; }
.anim-finder .c2 { width: 50%; background: var(--gh-brand-subtle); animation-delay: 0.2s; }
.anim-finder .c3 { width: 90%; animation-delay: 0.4s; }
@keyframes code-load { 0% { transform: scaleX(0.2); transform-origin: left; opacity: 0.5; } 100% { transform: scaleX(1); transform-origin: left; opacity: 1; } }

/* 7. Model */
.anim-model { position: relative; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; }
.anim-model .model-core { color: var(--gh-brand); z-index: 2; animation: float-icon 3s ease-in-out infinite alternate-reverse; filter: drop-shadow(0 0 4px var(--gh-brand-subtle)); }
.anim-model .orbit { position: absolute; border: 1px dashed var(--gh-border); border-radius: 50%; }
.anim-model .o1 { width: 56px; height: 56px; animation: spin 6s linear infinite; }
.anim-model .o2 { width: 76px; height: 76px; animation: spin 8s linear infinite reverse; }
.anim-model .particle { position: absolute; top: -3px; left: 50%; width: 6px; height: 6px; background: var(--gh-brand); border-radius: 50%; transform: translateX(-50%); box-shadow: 0 0 6px var(--gh-brand); }
@keyframes spin { 100% { transform: rotate(360deg); } }

/* 8. Index */
.anim-index { position: relative; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; }
.anim-index .db-stack { display: flex; flex-direction: column; gap: 4px; position: relative; }
.anim-index .db-layer { width: 44px; height: 12px; border-radius: 6px; border: 2px solid var(--gh-text-3); background: var(--gh-bg-0); z-index: 1; }
.anim-index .scanner { position: absolute; width: 56px; left: -6px; height: 2px; background: var(--gh-brand); box-shadow: 0 0 8px 1px var(--gh-brand); animation: scan-up-down 2.5s cubic-bezier(0.45, 0, 0.55, 1) infinite; z-index: 2; }
@keyframes scan-up-down { 0% { top: -2px; } 50% { top: 104%; } 100% { top: -2px; } }

/* 9. Agent */
.anim-agent { position: relative; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; }
.anim-agent .agent-bot { color: var(--gh-text-1); z-index: 2; animation: float-icon 2s ease-in-out infinite alternate; }
.anim-agent .pulse-wave { position: absolute; width: 32px; height: 32px; background: var(--gh-brand); opacity: 0; border-radius: 50%; animation: ping 3s cubic-bezier(0, 0, 0.2, 1) infinite; }
.anim-agent .w2 { animation-delay: 1.5s; }
@keyframes ping { 75%, 100% { transform: scale(3.5); opacity: 0; } 0% { transform: scale(1); opacity: 0.3; } }

/* ── Responsive ── */
@media (max-width: 960px) {
  .qs-steps-grid {
    flex-wrap: nowrap;
    overflow-x: auto;
    justify-content: flex-start;
    padding: var(--gh-space-4);
    scroll-snap-type: x mandatory;
  }

  .qs-step-col {
    scroll-snap-align: center;
  }

  .qs-step-col:not(:first-child) {
    margin-left: var(--gh-space-4);
  }

  .qs-step-col:nth-child(n) {
    transform: none; /* remove rotation overlap on mobile for pure scrolling */
  }

  .qs-step-col:hover {
    transform: translateY(-8px); /* less dramatic pop on mobile */
  }

  .qs-features-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 640px) {
  .qs-hero {
    min-height: 85vh;
    padding: var(--gh-space-20) var(--gh-space-4) var(--gh-space-8);
  }

  .qs-hero-inner {
    padding: var(--gh-space-8) var(--gh-space-4);
    box-shadow: none; /* Reduce load on mobile */
  }

  .qs-hero-logo {
    margin-bottom: var(--gh-space-6);
  }

  .qs-hero-title {
    font-size: clamp(1.6rem, 8vw, 2.2rem);
  }

  .qs-hero-actions {
    flex-direction: column;
    width: 100%;
    max-width: 280px;
  }

  .qs-btn {
    justify-content: center;
  }

  .qs-steps-grid {
    flex-direction: column;
    padding: var(--gh-space-4) 0;
  }

  .qs-step-col {
    width: 100%;
    height: auto;
  }

  .qs-step-col:not(:first-child) {
    margin-left: 0;
    margin-top: var(--gh-space-4);
  }

  .qs-branch-grid {
    flex-direction: column;
  }
}

/* ── Override Vuetify container max-width ── */
:deep(.v-container) {
  max-width: none;
  padding: 0;
}
</style>
