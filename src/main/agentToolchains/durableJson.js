import fs from 'node:fs'
import path from 'node:path'

export function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

export function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

export function frozenClone(value) {
  return deepFreeze(structuredClone(value))
}

export function durableWriteJson(filePath, value, { fsImpl = fs, mode = 0o600 } = {}) {
  const directory = path.dirname(filePath)
  const temporaryPath = `${filePath}.tmp`
  const bytes = Buffer.from(`${canonicalJson(value)}\n`)
  let fileDescriptor = null
  let directoryDescriptor = null
  try {
    fsImpl.rmSync(temporaryPath, { force: true })
    fileDescriptor = fsImpl.openSync(temporaryPath, 'wx', mode)
    fsImpl.writeFileSync(fileDescriptor, bytes)
    fsImpl.fsyncSync(fileDescriptor)
    fsImpl.closeSync(fileDescriptor)
    fileDescriptor = null
    fsImpl.renameSync(temporaryPath, filePath)
    directoryDescriptor = fsImpl.openSync(directory, 'r')
    fsImpl.fsyncSync(directoryDescriptor)
    fsImpl.closeSync(directoryDescriptor)
    directoryDescriptor = null
  } catch (error) {
    if (fileDescriptor !== null) {
      try {
        fsImpl.closeSync(fileDescriptor)
      } catch {
        // Best-effort cleanup after a failed durable write.
      }
    }
    if (directoryDescriptor !== null) {
      try {
        fsImpl.closeSync(directoryDescriptor)
      } catch {
        // Best-effort cleanup after a failed durable write.
      }
    }
    try {
      fsImpl.rmSync(temporaryPath, { force: true })
    } catch {
      // Preserve the original durable-write failure.
    }
    throw error
  }
}
