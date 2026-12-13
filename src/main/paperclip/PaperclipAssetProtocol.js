import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const PAPERCLIP_ASSET_SCHEME = 'githave-paperclip-asset'

const ASSET_ID_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const DEFAULT_MAX_RANGE_BYTES = 1024 * 1024
const ALLOWED_MIME_TYPES = new Set([
  'font/woff',
  'font/woff2',
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/x-icon',
  'text/css'
])
const ASSET_KEYS = Object.freeze(['assetId', 'file', 'mimeType', 'sha256', 'size'])

export class PaperclipAssetProtocolError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipAssetProtocolError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipAssetProtocolError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

function isClosedAssetId(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    ASSET_ID_PATTERN.test(value)
  )
}

function isClosedAssetFile(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 512 &&
    value.startsWith('assets/') &&
    !value.includes('\0') &&
    !value.includes('\\') &&
    !path.posix.isAbsolute(value) &&
    !/^[A-Za-z]:/.test(value) &&
    path.posix.normalize(value) === value &&
    !value.split('/').includes('..')
  )
}

function validateAssetRecord(record) {
  if (
    !hasExactKeys(record, ASSET_KEYS) ||
    !isClosedAssetId(record.assetId) ||
    !isClosedAssetFile(record.file) ||
    !ALLOWED_MIME_TYPES.has(record.mimeType) ||
    !SHA256_PATTERN.test(record.sha256) ||
    !Number.isSafeInteger(record.size) ||
    record.size <= 0
  ) {
    fail('ASSET_MANIFEST_INVALID', 'Paperclip asset manifest is invalid')
  }
}

function assertSafeCss(bytes) {
  const css = bytes.toString('utf8')
  if (
    /@import\b/i.test(css) ||
    /expression\s*\(/i.test(css) ||
    /url\s*\(\s*['"]?\s*(?:https?:|\/\/|blob:|javascript:|data:(?:text\/html|application\/(?:javascript|wasm)))/i.test(
      css
    )
  ) {
    fail('ASSET_INTEGRITY_MISMATCH', 'Paperclip stylesheet escaped its asset authority')
  }
}

function emptyResponse(status, extraHeaders = undefined) {
  return new Response(null, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...(extraHeaders ?? {})
    }
  })
}

function readHeader(headers, name) {
  if (headers && typeof headers.get === 'function') return headers.get(name)
  if (!isPlainObject(headers)) return null
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name && typeof value === 'string') return value
  }
  return null
}

function parseRange(value, size, maxRangeBytes) {
  if (value === null) return { end: size - 1, start: 0, status: 200 }
  if (typeof value !== 'string' || value.length > 128 || value.includes(',')) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || (match[1] === '' && match[2] === '')) return null

  let start
  let end
  if (match[1] === '') {
    const suffixLength = Number(match[2])
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null
    end = size - 1
    start = Math.max(0, size - suffixLength)
  } else {
    start = Number(match[1])
    end = match[2] === '' ? size - 1 : Number(match[2])
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      start >= size
    ) {
      return null
    }
    end = Math.min(end, size - 1)
  }
  if (end - start + 1 > maxRangeBytes) return null
  return { end, start, status: 206 }
}

function parseAssetId(rawUrl) {
  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length === 0 ||
    rawUrl.length > 512 ||
    rawUrl.includes('%')
  ) {
    return null
  }
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (
    url.protocol !== `${PAPERCLIP_ASSET_SCHEME}:` ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    !isClosedAssetId(url.hostname)
  ) {
    return null
  }
  return url.hostname
}

export class PaperclipAssetProtocol {
  #assets
  #closed = false
  #maxRangeBytes
  #uiRoot

  constructor(options) {
    const hasClosedOptionKeys =
      hasExactKeys(options, ['manifest', 'runtimeRoot']) ||
      hasExactKeys(options, ['manifest', 'maxRangeBytes', 'runtimeRoot'])
    const maxRangeBytes = options?.maxRangeBytes ?? DEFAULT_MAX_RANGE_BYTES
    if (
      !hasClosedOptionKeys ||
      typeof options.runtimeRoot !== 'string' ||
      !path.isAbsolute(options.runtimeRoot) ||
      !isPlainObject(options.manifest) ||
      !Array.isArray(options.manifest.assets) ||
      !Number.isSafeInteger(maxRangeBytes) ||
      maxRangeBytes <= 0 ||
      maxRangeBytes > DEFAULT_MAX_RANGE_BYTES
    ) {
      fail('ASSET_MANIFEST_INVALID', 'Paperclip asset protocol options are invalid')
    }

    this.#uiRoot = path.resolve(options.runtimeRoot, 'ui')
    this.#maxRangeBytes = maxRangeBytes
    this.#assets = new Map()
    for (const record of options.manifest.assets) {
      validateAssetRecord(record)
      if (this.#assets.has(record.assetId)) {
        fail('ASSET_MANIFEST_INVALID', 'Paperclip asset ID is duplicated')
      }
      this.#assets.set(
        record.assetId,
        Object.freeze({
          assetId: record.assetId,
          file: record.file,
          mimeType: record.mimeType,
          sha256: record.sha256,
          size: record.size
        })
      )
    }
  }

  resolve(assetId) {
    if (this.#closed) fail('ASSET_PROTOCOL_CLOSED', 'Paperclip asset protocol is closed')
    if (!isClosedAssetId(assetId)) fail('ASSET_NOT_FOUND', 'Paperclip asset was not found')
    const record = this.#assets.get(assetId)
    if (!record) fail('ASSET_NOT_FOUND', 'Paperclip asset was not found')
    return Object.freeze({ assetId: record.assetId, mimeType: record.mimeType, size: record.size })
  }

  readStylesheet() {
    if (this.#closed) fail('ASSET_PROTOCOL_CLOSED', 'Paperclip asset protocol is closed')
    const stylesheets = [...this.#assets.values()].filter(
      (record) => record.mimeType === 'text/css'
    )
    if (stylesheets.length === 0) return null
    if (stylesheets.length !== 1) {
      fail('ASSET_MANIFEST_INVALID', 'Paperclip asset manifest has ambiguous stylesheets')
    }
    return this.#readVerified(stylesheets[0]).toString('utf8')
  }

  #readVerified(record) {
    const segments = record.file.split('/')
    let cursor = this.#uiRoot
    try {
      for (const segment of segments) {
        cursor = path.join(cursor, segment)
        if (fs.lstatSync(cursor).isSymbolicLink()) {
          fail('ASSET_NOT_FOUND', 'Paperclip asset was not found')
        }
      }
      const resolvedRoot = fs.realpathSync(this.#uiRoot)
      const resolvedFile = fs.realpathSync(cursor)
      if (!resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)) {
        fail('ASSET_NOT_FOUND', 'Paperclip asset was not found')
      }

      const noFollow = fs.constants.O_NOFOLLOW ?? 0
      const descriptor = fs.openSync(resolvedFile, fs.constants.O_RDONLY | noFollow)
      try {
        const stat = fs.fstatSync(descriptor)
        if (!stat.isFile() || stat.size !== record.size) {
          fail('ASSET_INTEGRITY_MISMATCH', 'Paperclip asset integrity check failed')
        }
        const bytes = fs.readFileSync(descriptor)
        const digest = crypto.createHash('sha256').update(bytes).digest('hex')
        if (bytes.length !== record.size || digest !== record.sha256) {
          fail('ASSET_INTEGRITY_MISMATCH', 'Paperclip asset integrity check failed')
        }
        if (record.mimeType === 'text/css') assertSafeCss(bytes)
        return bytes
      } finally {
        fs.closeSync(descriptor)
      }
    } catch (error) {
      if (error instanceof PaperclipAssetProtocolError) throw error
      fail('ASSET_NOT_FOUND', 'Paperclip asset was not found')
    }
  }

  async handle(request) {
    if (this.#closed) return emptyResponse(410)
    if (!isPlainObject(request) || request.method !== 'GET') return emptyResponse(405)
    const assetId = parseAssetId(request.url)
    const record = assetId === null ? null : this.#assets.get(assetId)
    if (!record) return emptyResponse(404)

    let bytes
    try {
      bytes = this.#readVerified(record)
    } catch (error) {
      if (error?.code === 'ASSET_NOT_FOUND') return emptyResponse(404)
      return emptyResponse(500)
    }

    const range = parseRange(
      readHeader(request.headers, 'range'),
      bytes.length,
      this.#maxRangeBytes
    )
    if (range === null) {
      return emptyResponse(416, { 'content-range': `bytes */${bytes.length}` })
    }
    const body = bytes.subarray(range.start, range.end + 1)
    const headers = {
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
      'content-length': String(body.length),
      'content-type': record.mimeType,
      'x-content-type-options': 'nosniff'
    }
    if (range.status === 206) {
      headers['content-range'] = `bytes ${range.start}-${range.end}/${bytes.length}`
    }
    return new Response(body, { headers, status: range.status })
  }

  dispose() {
    if (this.#closed) return false
    this.#closed = true
    this.#assets.clear()
    return true
  }
}
