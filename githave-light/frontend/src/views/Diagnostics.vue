<script setup>
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const loading = ref(true)
const diagnostics = reactive({
  platform: { label: 'Platform', value: '-', status: 'info' },
  arch: { label: 'Architecture', value: '-', status: 'info' },
  homeDir: { label: 'Home Directory', value: '-', status: 'info' },
  userDataPath: { label: 'App Data Path', value: '-', status: 'info' },
  git: { label: 'Git', value: 'checking...', status: 'warning' },
  python: { label: 'Python', value: 'checking...', status: 'warning' },
  pandoc: { label: 'Pandoc', value: 'checking...', status: 'warning' },
  proxy: { label: 'Proxy', value: 'detecting...', status: 'warning' },
})

onMounted(async () => {
  try {
    const { bridge } = await import('../bridge/wails.js')

    // System info
    const platform = await bridge.system.getPlatform()
    if (platform) {
      diagnostics.platform.value = platform
      diagnostics.platform.status = 'success'
    }

    const arch = await bridge.system.getArch()
    if (arch) {
      diagnostics.arch.value = arch
      diagnostics.arch.status = 'success'
    }

    const homeDir = await bridge.system.getHomeDir()
    if (homeDir) {
      diagnostics.homeDir.value = homeDir
      diagnostics.homeDir.status = 'success'
    }

    const userDataPath = await bridge.system.getUserDataPath()
    if (userDataPath) {
      diagnostics.userDataPath.value = userDataPath
      diagnostics.userDataPath.status = 'success'
    }

    // Dependencies check
    const deps = await bridge.git.checkDependencies()
    if (deps) {
      diagnostics.git.value = deps.git ? 'Installed' : 'Not found'
      diagnostics.git.status = deps.git ? 'success' : 'danger'

      diagnostics.python.value = deps.python ? 'Installed' : 'Not found'
      diagnostics.python.status = deps.python ? 'success' : 'danger'

      diagnostics.pandoc.value = deps.pandoc ? 'Installed' : 'Not found'
      diagnostics.pandoc.status = deps.pandoc ? 'success' : 'warning'
    }

    // Proxy detection
    const proxyConfig = await bridge.proxy.getConfig()
    if (proxyConfig && proxyConfig.detected) {
      diagnostics.proxy.value = proxyConfig.http || proxyConfig.https
      diagnostics.proxy.status = 'success'
    } else {
      diagnostics.proxy.value = 'No proxy detected'
      diagnostics.proxy.status = 'info'
    }

  } catch (err) {
    console.warn('[Diagnostics] Wails bridge not available:', err)
    Object.keys(diagnostics).forEach(key => {
      diagnostics[key].value = 'N/A (standalone mode)'
      diagnostics[key].status = 'warning'
    })
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="diagnostics">
    <!-- Titlebar -->
    <div class="titlebar" style="--wails-draggable: drag">
      <button class="btn btn-back" @click="router.push('/')">← Back</button>
      <div class="titlebar-title">System Diagnostics</div>
      <div></div>
    </div>

    <div class="content">
      <h2 class="page-title">🔍 Environment Diagnostics</h2>
      <p class="page-desc">
        Verifying Wails backend connectivity and system dependencies.
      </p>

      <div v-if="loading" class="loading">
        <div class="loading-spinner"></div>
        <span>Running diagnostics...</span>
      </div>

      <div v-else class="diag-grid">
        <div
          v-for="(item, key) in diagnostics"
          :key="key"
          class="card diag-card"
        >
          <div class="diag-header">
            <span class="status-dot" :class="item.status"></span>
            <span class="diag-label">{{ item.label }}</span>
          </div>
          <div class="diag-value selectable">{{ item.value }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.diagnostics {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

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
}

.btn-back {
  font-size: var(--font-size-xs);
  padding: var(--space-xs) var(--space-sm);
}

.content {
  flex: 1;
  padding: var(--space-xl);
  max-width: 800px;
  margin: 0 auto;
  width: 100%;
}

.page-title {
  font-size: var(--font-size-xl);
  font-weight: 700;
  margin-bottom: var(--space-sm);
}

.page-desc {
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  margin-bottom: var(--space-xl);
}

.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-md);
  padding: var(--space-2xl);
  color: var(--color-text-secondary);
}

.loading-spinner {
  width: 20px;
  height: 20px;
  border: 2px solid var(--color-border);
  border-top-color: var(--color-accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.diag-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-md);
}

.diag-card {
  padding: var(--space-md);
}

.diag-header {
  display: flex;
  align-items: center;
  margin-bottom: var(--space-sm);
}

.diag-label {
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.diag-value {
  font-size: var(--font-size-sm);
  font-family: var(--font-mono);
  color: var(--color-text-primary);
  word-break: break-all;
}

@media (max-width: 640px) {
  .diag-grid {
    grid-template-columns: 1fr;
  }
}
</style>
