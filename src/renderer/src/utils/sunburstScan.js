/**
 * sunburstScan — 文件树扫描 + 文件类型聚合（v1 SpaceLens.vue 抽出）
 *
 * spec-002 v2 C2：把 v1 内联在 SpaceLens.vue 的 buildFileTreeAsync /
 * analyzeFileTypes / shouldFilter* 抽成可复用纯函数（依赖 window.electron）。
 * 保持原行为完全一致，仅做函数迁出，不改算法。
 */

const fs = typeof window !== 'undefined' ? window.electron?.fs : null
const path = typeof window !== 'undefined' ? window.electron?.path : null

const FILTERED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  '.idea',
  '.vscode',
  'target',
  'bin',
  'obj',
  'vendor',
  'coverage',
  '__pycache__',
  'venv',
  'env',
  '.env'
])

const FILTERED_FILE_EXTS = [
  '.pyc',
  '.class',
  '.o',
  '.obj',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.log',
  '.tmp',
  '.temp',
  '.swp'
]
const FILTERED_FILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Gemfile.lock',
  'Cargo.lock'
])

export function shouldFilterDirectory(dirPath) {
  if (!path) return false
  const dirName = path.basename(dirPath)
  if (dirName.startsWith('.')) return true
  return FILTERED_DIR_NAMES.has(dirName)
}

export function shouldFilterFile(fileName) {
  if (fileName.startsWith('.')) return true
  if (FILTERED_FILE_NAMES.has(fileName)) return true
  return FILTERED_FILE_EXTS.some((ext) => fileName.endsWith(ext))
}

/**
 * 并发限流：避免 Promise.all(几千项) 同时打 IPC 把主进程打爆。
 * @param {Array} items
 * @param {(item:any)=>Promise} fn
 * @param {number} concurrency 并发上限
 * @returns {Promise<any[]>}
 */
async function mapWithConcurrency(items, fn, concurrency = 8) {
  const results = new Array(items.length)
  let idx = 0
  async function worker() {
    while (idx < items.length) {
      const i = idx++
      results[i] = await fn(items[i], i)
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

/**
 * 递归扫描文件树。
 *
 * 性能优化（v2.1 polish）：
 * - 移除冗余 fs.promises.access 调用（readdir 已确认存在，getFileStats 会 throw）
 *   → 每文件 IPC 从 2 次降到 1 次
 * - mapWithConcurrency 限制每目录同时打 8 个 IPC，避免 5000 文件项目把主进程
 *   IPC 队列打爆导致整体变慢
 * - onEnter 仍然每个目录调一次（让 UI 进度条频繁刷新）
 *
 * @param {string} dirPath
 * @param {string} parentName
 * @param {number} d 当前深度
 * @param {number} maxDepth
 * @param {Object} [opts]
 * @param {(p:string)=>void} [opts.onEnter] 进入目录回调
 * @param {(skipped:string, reason:string)=>void} [opts.onSkip]
 * @param {number} [opts.concurrency=8]
 * @returns {Promise<Object>}
 */
export async function buildFileTreeAsync(dirPath, parentName = '', d = 0, maxDepth = 3, opts = {}) {
  if (!fs || !path) {
    throw new Error('[sunburstScan] window.electron.fs/path 不可用')
  }

  const name = path.basename(dirPath)
  let totalSize = 0
  let totalCount = 0
  let children = []

  if (shouldFilterDirectory(dirPath)) {
    opts.onSkip?.(dirPath, 'filtered-dir')
    return {
      name,
      size: 0,
      count: 0,
      group: parentName,
      fullPath: dirPath,
      isDirectory: true,
      children: [],
      filtered: true
    }
  }

  opts.onEnter?.(dirPath)

  let files
  try {
    files = await fs.promises.readdir(dirPath)
    files = files.filter((f) => !shouldFilterFile(f))
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EACCES') {
      opts.onSkip?.(dirPath, 'permission-denied')
      return {
        name,
        size: 0,
        count: 0,
        group: parentName,
        fullPath: dirPath,
        isDirectory: true,
        children: [],
        inaccessible: true
      }
    }
    opts.onSkip?.(dirPath, `read-error:${err.code || err.message}`)
    return {
      name,
      size: 0,
      count: 0,
      group: parentName,
      fullPath: dirPath,
      isDirectory: true,
      children: []
    }
  }

  if (d >= maxDepth) {
    return {
      name,
      size: 0,
      count: 0,
      group: parentName,
      fullPath: dirPath,
      isDirectory: true,
      children: [],
      incomplete: true
    }
  }

  const concurrency = opts.concurrency || 8

  // 性能优化：批量 stat —— 一次 IPC 处理本层全部 entry，
  // 大仓库可省下 N-1 个 IPC roundtrip。失败时回退到单条 getFileStats。
  const fullPaths = files.map((f) => path.join(dirPath, f))
  let batchStats = null
  if (typeof window.electron.getFileStatsBatch === 'function') {
    try {
      batchStats = await window.electron.getFileStatsBatch(fullPaths)
    } catch {
      batchStats = null
    }
  }

  const results = await mapWithConcurrency(
    files,
    async (file, idx) => {
      const fullPath = fullPaths[idx]
      let statData
      let statErr
      if (batchStats && batchStats[idx]) {
        const entry = batchStats[idx]
        if (entry.ok) statData = entry.data
        else statErr = entry.error
      } else {
        try {
          statData = await window.electron.getFileStats(fullPath)
        } catch (err) {
          statErr = { code: err.code, message: err.message }
        }
      }

      if (statErr) {
        const code = statErr.code || ''
        if (code === 'ENOENT' || code === 'EACCES' || code === 'EPERM') {
          opts.onSkip?.(fullPath, `file-${code}`)
        } else {
          opts.onSkip?.(fullPath, `error:${statErr.message || code}`)
        }
        return null
      }
      if (!statData) return null

      if (statData.isDirectory) {
        const subtree = await buildFileTreeAsync(fullPath, name, d + 1, maxDepth, opts)
        totalSize += subtree.size
        totalCount += subtree.count
        return subtree
      } else if (statData.isFile) {
        const fileSizeKB = Math.ceil(statData.size / 1024)
        totalSize += fileSizeKB
        totalCount += 1
        return {
          name: file,
          size: fileSizeKB,
          count: 1,
          group: name,
          fullPath,
          isDirectory: false,
          children: [],
          incomplete: false
        }
      }
      return null
    },
    concurrency
  )
  children = results.filter((item) => item !== null)

  return {
    name,
    size: totalSize,
    count: totalCount,
    group: parentName,
    fullPath: dirPath,
    isDirectory: true,
    children
  }
}

// —— 文件类型聚合 ——

const FILE_TYPE_ICON_MAP = {
  '.js': 'mdi-language-javascript',
  '.ts': 'mdi-language-typescript',
  '.vue': 'mdi-vuejs',
  '.py': 'mdi-language-python',
  '.java': 'mdi-language-java',
  '.cpp': 'mdi-language-cpp',
  '.c': 'mdi-language-c',
  '.cs': 'mdi-language-csharp',
  '.php': 'mdi-language-php',
  '.rb': 'mdi-language-ruby',
  '.go': 'mdi-language-go',
  '.rs': 'mdi-language-rust',
  '.swift': 'mdi-language-swift',
  '.kt': 'mdi-language-kotlin',
  '.html': 'mdi-language-html5',
  '.css': 'mdi-language-css3',
  '.scss': 'mdi-sass',
  '.less': 'mdi-language-css3',
  '.json': 'mdi-code-json',
  '.xml': 'mdi-xml',
  '.yaml': 'mdi-file-code',
  '.yml': 'mdi-file-code',
  '.md': 'mdi-language-markdown',
  '.txt': 'mdi-file-document',
  '.sql': 'mdi-database',
  '.sh': 'mdi-console',
  '.bat': 'mdi-console',
  '.dockerfile': 'mdi-docker',
  '.gitignore': 'mdi-git'
}

export function getFileTypeIcon(ext) {
  return FILE_TYPE_ICON_MAP[ext] || 'mdi-file-outline'
}

/**
 * 聚合文件类型统计（按文件数量排序，取前 30 种）。
 * @returns {{ extension, count, size, percentage, icon }[]}
 */
export function analyzeFileTypes(tree) {
  if (!path) throw new Error('[sunburstScan] window.electron.path 不可用')

  const typeMap = new Map()

  function traverse(node) {
    if (!node.isDirectory && node.name) {
      const ext = path.extname(node.name).toLowerCase()
      if (ext && FILE_TYPE_ICON_MAP[ext]) {
        if (!typeMap.has(ext)) {
          typeMap.set(ext, { count: 0, size: 0, extension: ext })
        }
        const cur = typeMap.get(ext)
        cur.count += 1
        cur.size += node.size || 0
      }
    }
    if (node.children) {
      node.children.forEach(traverse)
    }
  }

  traverse(tree)

  const sortedTypes = Array.from(typeMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 30)

  const totalCount = sortedTypes.reduce((sum, t) => sum + t.count, 0) || 1
  sortedTypes.forEach((t) => {
    t.percentage = ((t.count / totalCount) * 100).toFixed(1)
    t.icon = getFileTypeIcon(t.extension)
  })

  return sortedTypes
}

/**
 * 计算自适应扫描深度（v1 同款算法）。
 */
export function computeScanDepth(repoPath, fullScan) {
  if (fullScan) return 50
  if (!path) return 3
  const parts = repoPath.split(path.sep || '/').filter(Boolean)
  const pathDepth = parts.length
  const adaptive = Math.floor((pathDepth - 3) / 0.3) + 3
  return Math.min(Math.max(adaptive, 3), 14)
}
