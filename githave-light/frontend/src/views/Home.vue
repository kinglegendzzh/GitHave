<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const platform = ref('detecting...')
const version = ref('2.0.0')
const status = ref('initializing')

onMounted(async () => {
  try {
    // Try to call Wails backend
    const { bridge } = await import('../bridge/wails.js')
    const p = await bridge.system.getPlatform()
    if (p) {
      platform.value = p
      status.value = 'connected'
    } else {
      platform.value = navigator.platform
      status.value = 'standalone'
    }
  } catch (err) {
    console.warn('[Home] Wails bridge not available, running in standalone mode', err)
    platform.value = navigator.platform
    status.value = 'standalone'
  }
})
</script>

<template>
  <div class="home">
    <!-- Title Bar Drag Region -->
    <div class="titlebar" style="--wails-draggable: drag">
      <div class="titlebar-title">GitHave Light</div>
      <div class="titlebar-version">v{{ version }}</div>
    </div>

    <!-- Main Content -->
    <div class="content">
      <div class="hero">
        <div class="logo-container">
          <div class="logo-icon">⚡</div>
        </div>
        <h1 class="hero-title">GitHave Light</h1>
        <p class="hero-subtitle">Lightweight AI Programming Assistant</p>
        <p class="hero-description">
          Powered by <strong>Wails v3</strong> + <strong>Vue 3</strong> — 
          A next-generation cross-platform desktop experience
        </p>
      </div>

      <!-- Status Cards -->
      <div class="status-grid">
        <div class="card status-card">
          <div class="status-card-header">
            <span class="status-dot" :class="status === 'connected' ? 'success' : 'warning'"></span>
            <span class="status-card-label">Backend</span>
          </div>
          <div class="status-card-value">{{ status }}</div>
        </div>

        <div class="card status-card">
          <div class="status-card-header">
            <span class="status-dot info"></span>
            <span class="status-card-label">Platform</span>
          </div>
          <div class="status-card-value">{{ platform }}</div>
        </div>

        <div class="card status-card">
          <div class="status-card-header">
            <span class="status-dot success"></span>
            <span class="status-card-label">Framework</span>
          </div>
          <div class="status-card-value">Wails v3</div>
        </div>

        <div class="card status-card">
          <div class="status-card-header">
            <span class="status-dot success"></span>
            <span class="status-card-label">Frontend</span>
          </div>
          <div class="status-card-value">Vue 3</div>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="actions">
        <button class="btn btn-primary" @click="router.push('/diagnostics')">
          🔍 System Diagnostics
        </button>
        <button class="btn" @click="router.push('/terminal')">
          💻 Terminal (PTY)
        </button>
        <button class="btn" @click="router.push('/editor')">
          📝 Code Editor
        </button>
        <a class="btn" data-wml-openURL="https://github.com/kinglegendzzh/githave">
          📦 GitHub
        </a>
      </div>

      <!-- Migration Progress -->
      <div class="card migration-card">
        <h3 class="migration-title">Migration Progress: Electron → Wails</h3>
        <div class="migration-items">
          <div class="migration-item done">
            <span class="migration-check">✅</span>
            <span>Project scaffolding & Go service layer</span>
          </div>
          <div class="migration-item done">
            <span class="migration-check">✅</span>
            <span>Wails bridge abstraction (preload API mapping)</span>
          </div>
          <div class="migration-item pending">
            <span class="migration-check">🔲</span>
            <span>PTY terminal integration (creack/pty)</span>
          </div>
          <div class="migration-item pending">
            <span class="migration-check">🔲</span>
            <span>Monaco Editor WebView compatibility</span>
          </div>
          <div class="migration-item pending">
            <span class="migration-check">🔲</span>
            <span>Go backend services consolidation</span>
          </div>
          <div class="migration-item pending">
            <span class="migration-check">🔲</span>
            <span>UI component migration (Ant Design Vue)</span>
          </div>
          <div class="migration-item pending">
            <span class="migration-check">🔲</span>
            <span>System tray & auto-update</span>
          </div>
          <div class="migration-item pending">
            <span class="migration-check">🔲</span>
            <span>Three-platform CI/CD pipeline</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.home {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

/* Titlebar */
.titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 50px;
  padding: 0 var(--space-lg);
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.titlebar-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
  letter-spacing: 0.5px;
}

.titlebar-version {
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
  font-family: var(--font-mono);
}

/* Hero */
.content {
  flex: 1;
  padding: var(--space-2xl) var(--space-xl);
  max-width: 800px;
  margin: 0 auto;
  width: 100%;
}

.hero {
  text-align: center;
  margin-bottom: var(--space-xl);
}

.logo-container {
  margin-bottom: var(--space-md);
}

.logo-icon {
  font-size: 48px;
  line-height: 1;
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { transform: scale(1); opacity: 0.9; }
  50% { transform: scale(1.05); opacity: 1; }
}

.hero-title {
  font-size: var(--font-size-2xl);
  font-weight: 700;
  color: var(--color-text-primary);
  margin-bottom: var(--space-xs);
}

.hero-subtitle {
  font-size: var(--font-size-lg);
  color: var(--color-accent);
  margin-bottom: var(--space-sm);
}

.hero-description {
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
  line-height: 1.6;
}

/* Status Grid */
.status-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-md);
  margin-bottom: var(--space-xl);
}

.status-card {
  padding: var(--space-md);
  text-align: center;
}

.status-card-header {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: var(--space-sm);
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 1px;
}

.status-card-value {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--color-text-primary);
  font-family: var(--font-mono);
}

/* Actions */
.actions {
  display: flex;
  justify-content: center;
  gap: var(--space-md);
  margin-bottom: var(--space-xl);
  flex-wrap: wrap;
}

/* Migration Card */
.migration-card {
  margin-bottom: var(--space-xl);
}

.migration-title {
  font-size: var(--font-size-lg);
  font-weight: 600;
  margin-bottom: var(--space-md);
  color: var(--color-text-primary);
}

.migration-items {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.migration-item {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  font-size: var(--font-size-sm);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  transition: background var(--transition-fast);
}

.migration-item:hover {
  background: var(--color-bg-hover);
}

.migration-item.done {
  color: var(--color-text-primary);
}

.migration-item.pending {
  color: var(--color-text-secondary);
}

.migration-check {
  font-size: var(--font-size-md);
  flex-shrink: 0;
}

/* Responsive */
@media (max-width: 640px) {
  .status-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .actions {
    flex-direction: column;
    align-items: center;
  }
}
</style>
