import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

const DEFAULT_OWNER = 'kinglegendzzh'
const DEFAULT_REPO = 'GitHave'
const DEFAULT_RETRIES = 3
const DEFAULT_TIMEOUT_MS = 60_000

function fileNameFromUrl(value) {
  const raw = typeof value === 'string' ? value : value?.url
  if (!raw) return ''

  try {
    return path.basename(decodeURIComponent(new URL(raw, 'https://example.invalid').pathname))
  } catch {
    return path.basename(String(raw))
  }
}

function matchesArch(fileName, arch) {
  const lower = fileName.toLowerCase()
  if (arch === 'arm64') return lower.includes('arm64')
  if (arch === 'x64') return lower.includes('x64') || !lower.includes('arm64')
  return lower.includes(arch.toLowerCase())
}

export function selectMacDmgAsset(updateInfo, arch) {
  const files = Array.isArray(updateInfo?.files) ? updateInfo.files : []
  const candidates = files
    .map((file) => ({ ...file, fileName: fileNameFromUrl(file) }))
    .filter((file) => file.fileName.toLowerCase().endsWith('.dmg'))

  const asset = candidates.find((file) => matchesArch(file.fileName, arch))
  if (!asset) {
    throw new Error(`未找到适用于 ${arch} 的 macOS DMG 安装包`)
  }
  if (!asset.sha512) {
    throw new Error(`DMG 安装包缺少 SHA-512 校验值: ${asset.fileName}`)
  }
  return asset
}

export function buildGitHubReleaseAssetUrl({
  version,
  fileName,
  owner = DEFAULT_OWNER,
  repo = DEFAULT_REPO
}) {
  if (!version || !fileName || path.basename(fileName) !== fileName) {
    throw new Error('无效的 GitHub Release 资产信息')
  }
  const tag = version.startsWith('v') ? version : `v${version}`
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(fileName)}`
}

export function buildGitHubReleasePageUrl({ version, owner = DEFAULT_OWNER, repo = DEFAULT_REPO }) {
  if (!version) return `https://github.com/${owner}/${repo}/releases/latest`
  const tag = version.startsWith('v') ? version : `v${version}`
  return `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(tag)}`
}

export async function verifyFileSha512(filePath, expectedSha512) {
  const hash = crypto.createHash('sha512')
  const handle = await fs.open(filePath, 'r')
  const buffer = Buffer.allocUnsafe(1024 * 1024)

  try {
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead === 0) break
      hash.update(buffer.subarray(0, bytesRead))
    }
  } finally {
    await handle.close()
  }

  return hash.digest('base64') === expectedSha512
}

function createAttemptSignal(parentSignal, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const onAbort = () => controller.abort(parentSignal?.reason)
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason)
    else parentSignal.addEventListener('abort', onAbort, { once: true })
  }
  let timeout
  const refresh = () => {
    clearTimeout(timeout)
    timeout = setTimeout(() => {
      timedOut = true
      controller.abort(new Error('下载连接超时'))
    }, timeoutMs)
  }
  refresh()

  return {
    signal: controller.signal,
    refresh,
    get timedOut() {
      return timedOut
    },
    cleanup() {
      clearTimeout(timeout)
      parentSignal?.removeEventListener('abort', onAbort)
    }
  }
}

async function downloadAttempt({
  url,
  partPath,
  expectedSha512,
  expectedSize,
  netFetch,
  signal,
  timeoutMs,
  onProgress
}) {
  const attemptSignal = createAttemptSignal(signal, timeoutMs)
  let handle

  try {
    const response = await netFetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: attemptSignal.signal,
      headers: {
        Accept: 'application/octet-stream',
        'User-Agent': 'GitHave-Updater'
      }
    })
    if (!response.ok || !response.body) {
      throw new Error(`GitHub 下载失败: HTTP ${response.status}`)
    }
    attemptSignal.refresh()

    const total = Number(response.headers.get('content-length')) || Number(expectedSize) || 0
    const hash = crypto.createHash('sha512')
    const reader = response.body.getReader()
    handle = await fs.open(partPath, 'w')
    let transferred = 0

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      attemptSignal.refresh()
      const chunk = Buffer.from(value)
      await handle.write(chunk)
      hash.update(chunk)
      transferred += chunk.length
      onProgress?.({
        transferred,
        total,
        percent: total > 0 ? (transferred / total) * 100 : 0
      })
    }

    await handle.close()
    handle = null

    if (hash.digest('base64') !== expectedSha512) {
      throw new Error('下载完成，但 DMG 的 SHA-512 校验失败')
    }
  } catch (error) {
    if (attemptSignal.timedOut) {
      throw new Error(`下载连接超过 ${Math.round(timeoutMs / 1000)} 秒没有收到数据`)
    }
    throw error
  } finally {
    attemptSignal.cleanup()
    if (handle) await handle.close()
  }
}

function isAbortError(error, signal) {
  return signal?.aborted || error?.name === 'AbortError'
}

export async function downloadMacDmg({
  updateInfo,
  arch,
  downloadsDir,
  netFetch,
  signal,
  onProgress,
  logger = console,
  retries = DEFAULT_RETRIES,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  owner = DEFAULT_OWNER,
  repo = DEFAULT_REPO
}) {
  if (typeof netFetch !== 'function') {
    throw new Error('macOS 更新下载器缺少网络实现')
  }

  const asset = selectMacDmgAsset(updateInfo, arch)
  const finalPath = path.join(downloadsDir, asset.fileName)
  const partPath = `${finalPath}.part`
  const url = buildGitHubReleaseAssetUrl({
    version: updateInfo.version,
    fileName: asset.fileName,
    owner,
    repo
  })

  await fs.mkdir(downloadsDir, { recursive: true })
  try {
    if (await verifyFileSha512(finalPath, asset.sha512)) {
      onProgress?.({
        transferred: Number(asset.size) || 0,
        total: Number(asset.size) || 0,
        percent: 100
      })
      return { filePath: finalPath, asset, url, reused: true }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') logger.warn(`现有 DMG 无法复用: ${error.message}`)
  }

  await fs.rm(finalPath, { force: true })
  let lastError
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw new Error('已取消更新下载')
    await fs.rm(partPath, { force: true })
    try {
      await downloadAttempt({
        url,
        partPath,
        expectedSha512: asset.sha512,
        expectedSize: asset.size,
        netFetch,
        signal,
        timeoutMs,
        onProgress
      })
      await fs.rename(partPath, finalPath)
      return { filePath: finalPath, asset, url, reused: false }
    } catch (error) {
      lastError = error
      await fs.rm(partPath, { force: true })
      if (isAbortError(error, signal)) throw new Error('已取消更新下载')
      logger.warn(`DMG 下载第 ${attempt}/${retries} 次失败: ${error.message}`)
    }
  }

  throw lastError || new Error('DMG 下载失败')
}
