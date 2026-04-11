# GitHave Light

> Lightweight cross-platform desktop client for GitHave, powered by **Wails v3** + **Vue 3**.

This is the next-generation GitHave desktop client, migrated from Electron to Wails for dramatically reduced binary size, lower memory usage, and faster startup.

## Why Wails?

| Metric | Electron (v1) | Wails (v2) |
|--------|:---:|:---:|
| Install size | ~300 MB | ~60-80 MB |
| Idle memory | ~200-300 MB | ~50-80 MB |
| Startup time | 3-5s | <1s |
| Processes | 5+ | 1 |

## Prerequisites

- **Go** 1.25+ (auto-downloaded via GOTOOLCHAIN)
- **Node.js** 18+
- **Wails CLI**: `go install github.com/wailsapp/wails/v3/cmd/wails3@latest`
- **Task**: `go install github.com/go-task/task/v3/cmd/task@latest`

### Platform-specific

- **macOS**: Xcode Command Line Tools (`xcode-select --install`)
- **Windows**: WebView2 Runtime (pre-installed on Windows 11)
- **Linux**: `gtk3`, `webkit2gtk-4.0`

## Quick Start

```bash
# Install frontend dependencies
cd frontend && npm install && cd ..

# Run in development mode (hot reload)
wails3 dev

# Build production binary
wails3 build
```

## Project Structure

```
githave-light/
├── main.go                  # Wails application entry point
├── services/                # Go backend services (replaces Electron preload bridge)
│   ├── system.go            # Platform, paths, environment
│   ├── file.go              # File system operations
│   ├── config.go            # YAML config read/write
│   ├── process.go           # Child process management
│   ├── git.go               # Git operations & dependency checks
│   ├── terminal.go          # PTY terminal emulation (stub)
│   └── proxy.go             # System proxy detection
├── frontend/                # Vue 3 frontend (same stack as Electron version)
│   ├── src/
│   │   ├── bridge/          # Wails ↔ Electron API compatibility layer
│   │   │   └── wails.js     # Drop-in replacement for window.electron.*
│   │   ├── router/          # Vue Router config
│   │   ├── views/           # Page components
│   │   ├── styles/          # Global CSS design system
│   │   ├── App.vue          # Root component
│   │   └── main.js          # Vue entry point
│   └── package.json
├── build/                   # Wails build config & platform assets
├── Taskfile.yml             # Task runner config
├── go.mod / go.sum          # Go module definition
└── README.md
```

## Migration from Electron

The `frontend/src/bridge/wails.js` module provides a compatibility layer that maps Electron's `window.electron.*` preload APIs to Wails Go service bindings. This enables incremental migration of existing Vue components.

### API Mapping Example

```javascript
// Electron (before)
const platform = window.electron.platform
const data = await window.electron.readFile(path)

// Wails (after)  
import { bridge } from '@/bridge/wails'
const platform = await bridge.system.getPlatform()
const data = await bridge.file.readFile(path)
```

## License

MIT
