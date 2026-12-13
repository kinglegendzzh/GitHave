import { baseCompile } from '@intlify/message-compiler'
import fs from 'node:fs'
import path from 'node:path'

const LOCALE_JSON_PATTERN = /[/\\]src[/\\]renderer[/\\]src[/\\]i18n[/\\]locales[/\\].+\.json$/
const VIRTUAL_PREFIX = '\0githave-i18n:'
const VIRTUAL_SUFFIX = '.mjs'

function compileValue(value, sourcePath) {
  if (typeof value === 'string') {
    try {
      return baseCompile(value, { mode: 'arrow', location: false }).code
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`Cannot precompile vue-i18n message at ${sourcePath}: ${detail}`)
    }
  }

  if (Array.isArray(value)) {
    return `[${value.map((item, index) => compileValue(item, `${sourcePath}[${index}]`)).join(',')}]`
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).map(
      ([key, item]) => `${JSON.stringify(key)}:${compileValue(item, `${sourcePath}.${key}`)}`
    )
    return `{${entries.join(',')}}`
  }

  return JSON.stringify(value)
}

export function compileLocaleJsonModule(source, id = '<locale>') {
  let messages
  try {
    messages = JSON.parse(source)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`Cannot parse vue-i18n locale ${id}: ${detail}`)
  }

  return `const messages = ${compileValue(messages, id)}\nexport default messages\n`
}

export function precompileI18nLocales() {
  return {
    name: 'githave-precompile-i18n-locales',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!source.endsWith('.json')) return null
      const id = path.isAbsolute(source)
        ? source
        : importer && source.startsWith('.')
          ? path.resolve(path.dirname(importer.split('?', 1)[0]), source)
          : null
      if (!id || !LOCALE_JSON_PATTERN.test(id)) return null
      return `${VIRTUAL_PREFIX}${encodeURIComponent(id)}${VIRTUAL_SUFFIX}`
    },
    load(id) {
      if (!id.startsWith(VIRTUAL_PREFIX) || !id.endsWith(VIRTUAL_SUFFIX)) return null
      const localePath = decodeURIComponent(
        id.slice(VIRTUAL_PREFIX.length, -VIRTUAL_SUFFIX.length)
      )
      return compileLocaleJsonModule(fs.readFileSync(localePath, 'utf8'), localePath)
    }
  }
}
