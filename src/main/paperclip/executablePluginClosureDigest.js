import crypto from 'node:crypto'

function fail(message) {
  const error = new Error(message)
  error.code = 'EXECUTABLE_PLUGIN_CLOSURE_INVALID'
  throw error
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

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('Executable plugin closure contains non-canonical data')
}

export function canonicalExecutablePluginClosureDigest(closure) {
  if (!isPlainObject(closure)) fail('Executable plugin closure is missing')
  const canonical = { ...closure }
  delete canonical.digest
  return crypto.createHash('sha256').update(canonicalJson(canonical)).digest('hex')
}
