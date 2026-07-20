<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import * as monaco from 'monaco-editor'

const editorRef = ref(null)
const status = ref('initializing')
const language = ref('javascript')
const error = ref('')

let editor = null

const sampleCode = `// GitHave Light - Monaco Editor Compatibility Test
// Running inside Wails WebView (WebKit on macOS)

import { bridge } from '@/bridge/wails'

async function initApp() {
  // System info
  const platform = await bridge.system.getPlatform()
  const arch = await bridge.system.getArch()
  console.log(\`Running on \${platform}/\${arch}\`)

  // Check dependencies
  const deps = await bridge.git.checkDependencies()
  if (deps.git) {
    console.log('Git is available')
  }

  // File operations
  const homeDir = await bridge.system.getHomeDir()
  const files = await bridge.file.readDirectory(homeDir)
  console.log(\`Found \${files.length} items in home directory\`)
}

initApp()
`

const languages = ['javascript', 'typescript', 'python', 'go', 'json', 'yaml', 'html', 'css', 'markdown']

onMounted(() => {
  try {
    // Configure Monaco workers for WebView environment
    self.MonacoEnvironment = {
      getWorker(_, label) {
        // Use simple worker for all languages in WebView
        const workerCode = 'self.onmessage = function() {}'
        const blob = new Blob([workerCode], { type: 'application/javascript' })
        return new Worker(URL.createObjectURL(blob))
      }
    }

    editor = monaco.editor.create(editorRef.value, {
      value: sampleCode,
      language: language.value,
      theme: 'vs-dark',
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: 2,
      wordWrap: 'on',
      lineNumbers: 'on',
      renderWhitespace: 'selection',
      bracketPairColorization: { enabled: true },
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      smoothScrolling: true,
      padding: { top: 12, bottom: 12 },
    })

    status.value = 'ready'
    console.log('[EditorView] Monaco Editor initialized successfully')
  } catch (err) {
    status.value = 'error'
    error.value = err.message
    console.error('[EditorView] Monaco init error:', err)
  }
})

watch(language, (newLang) => {
  if (editor) {
    const model = editor.getModel()
    if (model) {
      monaco.editor.setModelLanguage(model, newLang)
    }
  }
})

onBeforeUnmount(() => {
  if (editor) {
    editor.dispose()
    editor = null
  }
})
</script>

<template>
  <div class="editor-view">
    <div class="editor-header">
      <div class="editor-info">
        <span class="status-dot" :class="status === 'ready' ? 'success' : status === 'error' ? 'danger' : 'warning'"></span>
        <span class="editor-label">Monaco Editor (WebView Test)</span>
        <span class="editor-status">{{ status }}</span>
      </div>
      <div class="editor-controls">
        <select v-model="language" class="lang-select">
          <option v-for="lang in languages" :key="lang" :value="lang">{{ lang }}</option>
        </select>
      </div>
    </div>
    <div class="editor-error" v-if="error">{{ error }}</div>
    <div class="editor-container" ref="editorRef"></div>
  </div>
</template>

<style scoped>
.editor-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: #1e1e1e;
}

.editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.editor-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.editor-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.editor-status {
  font-size: 11px;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
}

.editor-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lang-select {
  padding: 4px 8px;
  font-size: 12px;
  font-family: var(--font-mono);
  background: var(--color-bg-card);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
  border-radius: 4px;
  cursor: pointer;
  outline: none;
}

.lang-select:hover {
  border-color: var(--color-border-hover);
}

.editor-error {
  padding: 8px 16px;
  background: rgba(248, 81, 73, 0.1);
  color: var(--color-danger);
  font-size: 12px;
  font-family: var(--font-mono);
}

.editor-container {
  flex: 1;
  overflow: hidden;
}
</style>
