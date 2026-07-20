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
          <span>{{ t('quickStart.hero.back') }}</span>
        </button>

        <div class="qs-hero-inner" ref="heroRef" :style="heroParallaxStyle">
          <div class="qs-hero-logo gh-reveal" style="transform: translateZ(40px)">
            <img :src="logoSrc" alt="GitHave" class="qs-logo-img" />
          </div>

          <h1 class="qs-hero-title gh-reveal" style="transform: translateZ(80px)">
            {{ t('quickStart.hero.title') }}<br />
            <span class="qs-hero-title-em">{{ t('quickStart.hero.emphasis') }}</span>
          </h1>

          <ul class="qs-hero-bullets gh-reveal" style="transform: translateZ(50px)">
            <li><v-icon size="14">mdi-telescope</v-icon><span>{{ t('quickStart.hero.bullets.structure') }}</span></li>
            <li><v-icon size="14">mdi-book-search</v-icon><span>{{ t('quickStart.hero.bullets.search') }}</span></li>
            <li><v-icon size="14">mdi-file-document-outline</v-icon><span>{{ t('quickStart.hero.bullets.report') }}</span></li>
          </ul>

          <div class="qs-hero-actions gh-reveal" style="transform: translateZ(100px)">
            <button class="qs-btn qs-btn-primary" @click="jumpToRoute('/repo')">
              <span>{{ t('quickStart.hero.primary') }}</span>
              <v-icon size="16">mdi-arrow-right</v-icon>
            </button>
          </div>

          <button class="qs-scroll-hint gh-reveal" @click="scrollToSteps">
            <span>{{ t('quickStart.hero.scrollHint') }}</span>
            <v-icon size="14">mdi-chevron-down</v-icon>
          </button>
        </div>
      </section>

      <!-- ── Steps Section ── -->
      <section class="qs-steps" id="steps-section">
        <div class="qs-section-inner">
          <h2 class="qs-section-title gh-reveal">{{ t('quickStart.stepsTitle') }}</h2>

          <div class="qs-steps-grid">
            <div
              v-for="(step, index) in steps"
              :key="index"
              class="qs-step-col gh-reveal"
              :class="{ 'qs-step-active': activeStep === index, visible: stepRevealed[index] }"
              :data-step-index="index"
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
                >{{ t('quickStart.optional') }}</v-chip>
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
                    :class="{ 'qs-sub-active': step.selectedSubStepKey === sub.key }"
                    @click.stop="selectSubStep(step, sub)"
                  >
                    <v-icon size="14" class="qs-sub-icon">{{ sub.icon }}</v-icon>
                    <span>{{ sub.title }}</span>
                  </div>
                  <div class="qs-sub-accordion" :class="{ 'expanded': step.selectedSubStepKey === sub.key }">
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
                {{ step.buttonText || t('quickStart.defaultCta') }}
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
          <h2 class="qs-section-title gh-reveal">{{ t('quickStart.featuresTitle') }}</h2>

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
                  {{ t('quickStart.experience') }}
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
import { useI18n } from 'vue-i18n'
import { prepare, layout } from '@chenglou/pretext'
import dynamicLoadingSvg from '../assets/load.svg'
import titleSrc from '../assets/title.svg'
import titleNSrc from '../assets/title-night.svg'

const router = useRouter()
const theme = useTheme()
const { t } = useI18n()
const loading = ref(true)
const activeStep = ref(0)
const stepRevealed = ref([false, false, false, false])
const heroRef = ref(null)
const matrixCanvas = ref(null)
let matrixInstance = null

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
  if (!step?.selectedSubStepKey) return ''
  const sub = step.subSteps?.find((s) => s.key === step.selectedSubStepKey)
  return sub?.description || ''
})

// Steps data — 用 selectedSubStepKey 保存"已选子项的稳定 key"，跨语言不丢
const stepSubSelections = ref({ model: null, repo: null, index: null })

const steps = computed(() => [
  {
    key: 'model',
    title: t('quickStart.steps.model.title'),
    icon: 'mdi-brain',
    route: '/model',
    buttonText: t('quickStart.steps.model.button'),
    subSteps: [
      { key: 'local',   title: t('quickStart.steps.model.sub.local.title'),   description: t('quickStart.steps.model.sub.local.description'),   icon: 'mdi-server' },
      { key: 'cloud',   title: t('quickStart.steps.model.sub.cloud.title'),   description: t('quickStart.steps.model.sub.cloud.description'),   icon: 'mdi-cloud' },
      { key: 'githave', title: t('quickStart.steps.model.sub.githave.title'), description: t('quickStart.steps.model.sub.githave.description'), icon: 'mdi-currency-usd' }
    ],
    selectedSubStepKey: stepSubSelections.value.model
  },
  {
    key: 'repo',
    title: t('quickStart.steps.repo.title'),
    icon: 'mdi-source-repository',
    route: '/repo',
    buttonText: t('quickStart.steps.repo.button'),
    subSteps: [
      { key: 'local',     title: t('quickStart.steps.repo.sub.local.title'),     description: t('quickStart.steps.repo.sub.local.description'),     icon: 'mdi-folder-open' },
      { key: 'link',      title: t('quickStart.steps.repo.sub.link.title'),      description: t('quickStart.steps.repo.sub.link.description'),      icon: 'mdi-link' },
      { key: 'clipboard', title: t('quickStart.steps.repo.sub.clipboard.title'), description: t('quickStart.steps.repo.sub.clipboard.description'), icon: 'mdi-clipboard-text' }
    ],
    selectedSubStepKey: stepSubSelections.value.repo
  },
  {
    key: 'index',
    title: t('quickStart.steps.index.title'),
    icon: 'mdi-database-search',
    route: '/scan',
    buttonText: t('quickStart.steps.index.button'),
    optional: true,
    subSteps: [
      { key: 'ai',        title: t('quickStart.steps.index.sub.ai.title'),        description: t('quickStart.steps.index.sub.ai.description'),        icon: 'mdi-brain' },
      { key: 'function',  title: t('quickStart.steps.index.sub.function.title'),  description: t('quickStart.steps.index.sub.function.description'),  icon: 'mdi-function' },
      { key: 'community', title: t('quickStart.steps.index.sub.community.title'), description: t('quickStart.steps.index.sub.community.description'), icon: 'mdi-account-group' }
    ],
    selectedSubStepKey: stepSubSelections.value.index
  },
  {
    key: 'explore',
    title: t('quickStart.steps.explore.title'),
    icon: 'mdi-rocket-launch',
    branches: [
      { title: t('layout.menu.space'),          icon: 'mdi-telescope',               value: '/space' },
      { title: t('layout.menu.search'),         icon: 'mdi-book-search',             value: '/search' },
      { title: t('layout.menu.report'),         icon: 'mdi-file-document-outline',   value: '/report' },
      { title: t('layout.menu.moduleGraphs'),   icon: 'mdi-sitemap-outline',         value: '/module-graphs' },
      { title: t('layout.menu.commitsHistory'), icon: 'mdi-source-commit',           value: '/commits/history' },
      { title: t('layout.menu.finder'),         icon: 'mdi-code-braces',             value: '/finder' }
    ]
  }
])

// Feature showcase data (simplified — no emoji, no 10-item lists)
const aiFeatures = computed(() => [
  { id: 'space',  title: t('quickStart.features.space.title'),  description: t('quickStart.features.space.description'),  icon: 'mdi-telescope',             route: '/space' },
  { id: 'search', title: t('quickStart.features.search.title'), description: t('quickStart.features.search.description'), icon: 'mdi-book-search',           route: '/search' },
  { id: 'graph',  title: t('quickStart.features.graph.title'),  description: t('quickStart.features.graph.description'),  icon: 'mdi-sitemap-outline',       route: '/module-graphs' },
  { id: 'report', title: t('quickStart.features.report.title'), description: t('quickStart.features.report.description'), icon: 'mdi-file-document-outline', route: '/report' },
  { id: 'commit', title: t('quickStart.features.commit.title'), description: t('quickStart.features.commit.description'), icon: 'mdi-source-commit',         route: '/commits/history' },
  { id: 'finder', title: t('quickStart.features.finder.title'), description: t('quickStart.features.finder.description'), icon: 'mdi-code-braces',           route: '/finder' },
  { id: 'model',  title: t('quickStart.features.model.title'),  description: t('quickStart.features.model.description'),  icon: 'mdi-brain',                 route: '/model' },
  { id: 'index',  title: t('quickStart.features.index.title'),  description: t('quickStart.features.index.description'),  icon: 'mdi-database-search',       route: '/scan' },
  { id: 'agent',  title: t('quickStart.features.agent.title'),  description: t('quickStart.features.agent.description'),  icon: 'mdi-robot-outline',         route: '/agent' }
])

// ── Methods ──

function selectSubStep(step, subStep) {
  if (!step?.key || !subStep?.key) return
  const current = stepSubSelections.value[step.key]
  stepSubSelections.value[step.key] = current === subStep.key ? null : subStep.key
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
  const keyMap = {
    '/space': 'layout.menu.space',
    '/search': 'layout.menu.search',
    '/report': 'layout.menu.report',
    '/module-graphs': 'layout.menu.moduleGraphs',
    '/commits/history': 'layout.menu.commitsHistory',
    '/finder': 'layout.menu.finder',
    '/sender': 'layout.menu.sender',
    '/model': 'layout.menu.model',
    '/scan': 'layout.menu.scan',
    '/agent': 'layout.menu.agent',
    '/repo': 'layout.menu.repo'
  }
  const k = keyMap[route]
  return k ? t(k) : route
}

// ── Scroll Reveal (IntersectionObserver) ──
let observer = null

function initScrollReveal() {
  observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          // Step cards bind `visible` reactively so Vue's class-patching can't wipe it
          // when activeStep changes; other reveal elements use direct classList.add
          const stepIdx = entry.target.dataset.stepIndex
          if (stepIdx !== undefined) {
            stepRevealed.value[Number(stepIdx)] = true
          } else {
            entry.target.classList.add('visible')
          }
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
