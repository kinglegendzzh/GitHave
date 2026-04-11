<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const loaded = ref(false)

onMounted(() => {
  // Simulate initial load
  setTimeout(() => { loaded.value = true }, 400)
})

const steps = [
  {
    num: 1,
    title: '选择 AI 模型',
    desc: '本地 Ollama 或云端 API 均可',
    icon: 'M9 2v2 M15 2v2 M9 20v2 M15 20v2 M2 9h2 M2 15h2 M20 9h2 M20 15h2 M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 9h6v6H9z',
    route: '/model',
    color: 'var(--color-brand)',
  },
  {
    num: 2,
    title: '导入项目仓库',
    desc: '本地导入或 GitHub 链接克隆',
    icon: 'M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9',
    route: '/repo',
    color: 'var(--color-accent)',
  },
  {
    num: 3,
    title: '构建代码索引',
    desc: 'AI 深度理解代码结构和语义',
    icon: 'M10.97 4.97a.75.75 0 0 1 1.07 1.05l-3.99 4.99a.75.75 0 0 1-1.08.02L4.324 8.384a.75.75 0 1 1 1.06-1.06l2.094 2.093 3.473-4.425z M2 7v-3a2 2 0 0 1 2-2h3 M17 2h3a2 2 0 0 1 2 2v3 M22 17v3a2 2 0 0 1-2 2h-3 M7 22H4a2 2 0 0 1-2-2v-3',
    route: '/scan',
    color: '#e879a0',
    optional: true,
  },
  {
    num: 4,
    title: '开始探索',
    desc: '搜索、分析、审查代码仓库',
    icon: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0 M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5',
    route: null,
    color: 'var(--color-warning)',
  },
]

const features = [
  { title: '深度搜索', desc: '基于 RAG 的智能代码搜索', icon: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.35-4.35', route: '/search', color: 'var(--color-brand)' },
  { title: '空间透镜', desc: '可视化代码仓库结构分析', icon: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', route: '/space', color: '#a78bfa' },
  { title: '脉络感知', desc: '代码模块依赖关系可视化', icon: 'M12 2a4 4 0 0 0-4 4c0 2 4 6 4 6s4-4 4-6a4 4 0 0 0-4-4z M5 10a2 2 0 0 0-2 2c0 1 2 3 2 3s2-2 2-3a2 2 0 0 0-2-2z M19 10a2 2 0 0 0-2 2c0 1 2 3 2 3s2-2 2-3a2 2 0 0 0-2-2z M12 14v4 M5 14v4 M19 14v4 M5 18h14', route: '/module-graphs', color: '#818cf8' },
  { title: '提交审查', desc: 'AI 辅助代码审查和分析', icon: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M2 12h5 M17 12h5', route: '/commits/history', color: 'var(--color-accent)' },
  { title: '代码视窗', desc: '内置文件浏览和预览', icon: 'M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2', route: '/finder', color: '#f59e0b' },
  { title: '文件枢纽', desc: 'Git 研究与文件分析中心', icon: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8', route: '/report', color: '#06b6d4' },
]

function jumpTo(route) {
  if (route) router.push(route)
}
</script>

<template>
  <div class="quickstart" :class="{ 'quickstart--loaded': loaded }">
    <!-- Hero -->
    <section class="hero">
      <h1 class="hero__title">
        <span class="hero__brand">GitHave</span>
        <span class="hero__tagline">AI 驱动的代码仓库助手</span>
      </h1>
      <div class="hero__features">
        <span class="hero__pill" v-for="f in ['AI搜索', 'AI理解', 'AI分析', 'AI生成', 'AI审查']" :key="f">
          {{ f }}
        </span>
      </div>
    </section>

    <!-- Steps -->
    <section class="steps">
      <h2 class="section-title">四步开始使用</h2>
      <div class="steps__grid">
        <div
          v-for="step in steps"
          :key="step.num"
          class="step-card"
          :class="{ 'step-card--clickable': step.route }"
          :style="{ '--accent': step.color, animationDelay: `${step.num * 80}ms` }"
          @click="jumpTo(step.route)"
        >
          <div class="step-card__num">{{ step.num }}</div>
          <div class="step-card__body">
            <div class="step-card__head">
              <svg class="step-card__icon" width="22" height="22" viewBox="0 0 24 24"
                fill="none" stroke="currentColor" stroke-width="1.75"
                stroke-linecap="round" stroke-linejoin="round"
                :style="{ color: step.color }">
                <path :d="step.icon" />
              </svg>
              <h3 class="step-card__title">{{ step.title }}</h3>
              <span v-if="step.optional" class="badge badge--warning" style="margin-left: 8px">可选</span>
            </div>
            <p class="step-card__desc">{{ step.desc }}</p>

            <!-- Step 4: explore branches -->
            <div v-if="!step.route && step.num === 4" class="step-card__branches">
              <button
                v-for="f in features.slice(0,4)"
                :key="f.title"
                class="branch-btn"
                @click.stop="jumpTo(f.route)"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" stroke-width="2"
                  stroke-linecap="round" stroke-linejoin="round"
                  :style="{ color: f.color }">
                  <path :d="f.icon" />
                </svg>
                {{ f.title }}
              </button>
            </div>

            <button v-if="step.route" class="btn btn--sm" :style="{ borderColor: step.color, color: step.color }" @click.stop="jumpTo(step.route)">
              {{ step.num === 1 ? '配置模型' : step.num === 2 ? '导入仓库' : '构建索引' }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Feature Grid -->
    <section class="feat-section">
      <h2 class="section-title">核心功能</h2>
      <div class="feat-grid">
        <div
          v-for="(f, i) in features"
          :key="f.title"
          class="feat-card"
          :style="{ animationDelay: `${i * 60}ms` }"
          @click="jumpTo(f.route)"
        >
          <div class="feat-card__icon-wrap" :style="{ background: f.color + '18' }">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="1.75"
              stroke-linecap="round" stroke-linejoin="round"
              :style="{ color: f.color }">
              <path :d="f.icon" />
            </svg>
          </div>
          <div class="feat-card__info">
            <h4 class="feat-card__title">{{ f.title }}</h4>
            <p class="feat-card__desc">{{ f.desc }}</p>
          </div>
          <svg class="feat-card__arrow" width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.quickstart {
  padding: var(--space-6) var(--space-8);
  max-width: 960px;
  margin: 0 auto;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 0.4s var(--ease-out), transform 0.4s var(--ease-out);
}
.quickstart--loaded {
  opacity: 1;
  transform: translateY(0);
}

/* Hero */
.hero {
  text-align: center;
  padding: var(--space-10) 0 var(--space-8);
}
.hero__title {
  font-size: var(--text-3xl);
  font-weight: 700;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.hero__brand {
  font-family: var(--font-heading);
  background: linear-gradient(135deg, var(--color-brand), var(--color-accent));
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.hero__tagline {
  font-size: var(--text-lg);
  font-weight: 400;
  color: var(--color-text-secondary);
}
.hero__features {
  display: flex;
  justify-content: center;
  gap: var(--space-2);
  margin-top: var(--space-5);
  flex-wrap: wrap;
}
.hero__pill {
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-full);
  font-size: var(--text-xs);
  font-weight: 500;
  background: var(--color-brand-muted);
  color: var(--color-brand);
}

/* Section title */
.section-title {
  font-size: var(--text-lg);
  font-weight: 600;
  margin-bottom: var(--space-5);
  color: var(--color-text-primary);
}

/* Steps */
.steps {
  margin-bottom: var(--space-10);
}
.steps__grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-4);
}
.step-card {
  display: flex;
  gap: var(--space-4);
  padding: var(--space-5);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  animation: slideUp var(--duration-slow) var(--ease-out) both;
  transition: border-color var(--duration-normal) var(--ease-out),
              box-shadow var(--duration-normal) var(--ease-out);
}
.step-card--clickable {
  cursor: pointer;
}
.step-card--clickable:hover {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}
.step-card__num {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: var(--accent);
  color: var(--color-text-inverse);
  font-family: var(--font-heading);
  font-size: var(--text-sm);
  font-weight: 700;
  flex-shrink: 0;
}
.step-card__body {
  flex: 1;
  min-width: 0;
}
.step-card__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-1);
}
.step-card__icon {
  flex-shrink: 0;
}
.step-card__title {
  font-size: var(--text-md);
  font-weight: 600;
}
.step-card__desc {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  margin-bottom: var(--space-3);
}
.step-card__branches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.branch-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-2);
  font-size: var(--text-xs);
  font-family: var(--font-body);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-out);
}
.branch-btn:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
  border-color: var(--color-border-strong);
}

/* Feature grid */
.feat-section {
  margin-bottom: var(--space-10);
}
.feat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-3);
}
.feat-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-4);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  cursor: pointer;
  animation: slideUp var(--duration-slow) var(--ease-out) both;
  transition: border-color var(--duration-normal) var(--ease-out),
              transform var(--duration-normal) var(--ease-out);
}
.feat-card:hover {
  border-color: var(--color-border-strong);
  transform: translateY(-1px);
}
.feat-card:active {
  transform: scale(0.98);
}
.feat-card__icon-wrap {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  flex-shrink: 0;
}
.feat-card__info {
  flex: 1;
  min-width: 0;
}
.feat-card__title {
  font-size: var(--text-sm);
  font-weight: 600;
  margin-bottom: 2px;
}
.feat-card__desc {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
}
.feat-card__arrow {
  color: var(--color-text-tertiary);
  flex-shrink: 0;
  opacity: 0;
  transition: opacity var(--duration-fast);
}
.feat-card:hover .feat-card__arrow {
  opacity: 1;
}
</style>
