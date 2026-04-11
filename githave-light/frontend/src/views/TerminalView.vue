<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { bridge } from '../bridge/wails.js'

const termRef = ref(null)
const status = ref('initializing')
const terminalId = ref(null)
const error = ref('')

let term = null
let fitAddon = null
let pollTimer = null

onMounted(async () => {
  try {
    // Initialize xterm.js
    term = new Terminal({
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
      theme: {
        background: '#0f1419',
        foreground: '#e6edf3',
        cursor: '#58a6ff',
        cursorAccent: '#0f1419',
        selectionBackground: '#264f78',
        black: '#0f1419',
        red: '#f85149',
        green: '#3fb950',
        yellow: '#d29922',
        blue: '#58a6ff',
        magenta: '#bc8cff',
        cyan: '#39c5cf',
        white: '#e6edf3',
        brightBlack: '#636c76',
        brightRed: '#ff7b72',
        brightGreen: '#56d364',
        brightYellow: '#e3b341',
        brightBlue: '#79c0ff',
        brightMagenta: '#d2a8ff',
        brightCyan: '#56d4dd',
        brightWhite: '#ffffff',
      },
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 5000,
      allowProposedApi: true,
    })

    fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.loadAddon(new WebLinksAddon())

    // Mount to DOM
    term.open(termRef.value)
    fitAddon.fit()

    status.value = 'xterm mounted'

    // Initialize PTY via Wails backend
    const result = await bridge.terminal.init({
      cols: term.cols,
      rows: term.rows,
      cwd: await bridge.system.getHomeDir(),
    })

    if (result && result.success) {
      terminalId.value = result.terminalId
      status.value = 'pty connected'

      // Forward xterm input to PTY
      term.onData((data) => {
        bridge.terminal.write(terminalId.value, data)
      })

      // Poll PTY output and write to xterm
      pollTimer = setInterval(async () => {
        try {
          const output = await bridge.terminal.read(terminalId.value)
          if (output) {
            term.write(output)
          }
        } catch (e) {
          // Terminal may have been destroyed
        }
      }, 50) // 50ms polling = 20fps, smooth enough

      // Handle resize
      term.onResize(({ cols, rows }) => {
        bridge.terminal.resize(terminalId.value, cols, rows)
      })

      status.value = 'running'
    } else {
      status.value = 'pty failed'
      error.value = result?.error || 'Unknown error'
      term.writeln('\x1b[31mFailed to initialize PTY terminal\x1b[0m')
      term.writeln(`\x1b[33mError: ${error.value}\x1b[0m`)
    }
  } catch (err) {
    status.value = 'error'
    error.value = err.message
    console.error('[TerminalView] Init error:', err)
  }
})

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer)
  if (terminalId.value) {
    bridge.terminal.destroy(terminalId.value)
  }
  if (term) term.dispose()
})

// Handle window resize
function handleResize() {
  if (fitAddon) fitAddon.fit()
}

// Expose resize handler
if (typeof window !== 'undefined') {
  window.addEventListener('resize', handleResize)
}
</script>

<template>
  <div class="terminal-view">
    <div class="terminal-header">
      <div class="terminal-info">
        <span class="status-dot" :class="status === 'running' ? 'success' : status === 'error' ? 'danger' : 'warning'"></span>
        <span class="terminal-label">Terminal (PTY + xterm.js)</span>
        <span class="terminal-status">{{ status }}</span>
      </div>
      <div class="terminal-id" v-if="terminalId">{{ terminalId }}</div>
    </div>
    <div class="terminal-error" v-if="error">{{ error }}</div>
    <div class="terminal-container" ref="termRef"></div>
  </div>
</template>

<style scoped>
.terminal-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: #0f1419;
}

.terminal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.terminal-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.terminal-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.terminal-status {
  font-size: 11px;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
}

.terminal-id {
  font-size: 11px;
  color: var(--color-text-muted);
  font-family: var(--font-mono);
}

.terminal-error {
  padding: 8px 16px;
  background: rgba(248, 81, 73, 0.1);
  color: var(--color-danger);
  font-size: 12px;
  font-family: var(--font-mono);
  border-bottom: 1px solid rgba(248, 81, 73, 0.2);
}

.terminal-container {
  flex: 1;
  padding: 4px;
  overflow: hidden;
}

/* Override xterm.js default styles for seamless integration */
.terminal-container :deep(.xterm) {
  height: 100%;
}

.terminal-container :deep(.xterm-viewport) {
  overflow-y: auto !important;
}

.terminal-container :deep(.xterm-viewport::-webkit-scrollbar) {
  width: 6px;
}

.terminal-container :deep(.xterm-viewport::-webkit-scrollbar-track) {
  background: transparent;
}

.terminal-container :deep(.xterm-viewport::-webkit-scrollbar-thumb) {
  background: var(--color-border);
  border-radius: 3px;
}
</style>
