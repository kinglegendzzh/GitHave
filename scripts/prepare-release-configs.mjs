#!/usr/bin/env node

import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import yaml from 'js-yaml'

const repoRoot = path.resolve(import.meta.dirname, '..')
const binDir = path.join(repoRoot, 'bin')

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function blankCredentialFields(value) {
  if (Array.isArray(value)) return value.map(blankCredentialFields)
  if (!value || typeof value !== 'object') return value

  for (const [key, child] of Object.entries(value)) {
    if (/^(api|api_key|api_token|token|secret|password|key)$/i.test(key)) {
      value[key] = ''
    } else {
      value[key] = blankCredentialFields(child)
    }
  }
  return value
}

export function sanitizeConfig(source) {
  const config = blankCredentialFields(clone(source))
  config.api_model ??= ''
  config.api_token = ''
  config.api_url ??= ''
  config.api_url_simple ??= ''
  config.authorNameMap = {}
  config.repos = []
  config.repos_daily = []
  config.webhook_url = ''
  if (config.proxy) {
    config.proxy.http_proxy = ''
    config.proxy.https_proxy = ''
    config.proxy.no_proxy = ''
  }
  return config
}

export function sanitizeFmConfig(source, existingTemplate = {}) {
  const config = blankCredentialFields(clone(source))
  config.zvec_config = existingTemplate.zvec_config || {
    engine: 'faiss',
    dimension: 1024,
    metric_type: 'cosine',
    python_path: '',
    query_threads: 4,
    optimize_on_build: true
  }
  return config
}

function assertCredentialFieldsAreEmpty(value, prefix = '') {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertCredentialFieldsAreEmpty(entry, `${prefix}[${index}]`))
    return
  }
  if (!value || typeof value !== 'object') return

  for (const [key, child] of Object.entries(value)) {
    const field = prefix ? `${prefix}.${key}` : key
    if (/^(api|api_key|api_token|token|secret|password|key)$/i.test(key) && child !== '') {
      throw new Error(`敏感字段未清空：${field}`)
    }
    assertCredentialFieldsAreEmpty(child, field)
  }
}

async function readYaml(file) {
  return yaml.load(await fs.readFile(file, 'utf8')) || {}
}

async function main() {
  const configSource = await readYaml(path.join(binDir, 'config.yaml'))
  const fmSource = await readYaml(path.join(binDir, 'fm.yaml'))
  const fmTemplate = await readYaml(path.join(binDir, 'fm.example.yaml'))
  const config = sanitizeConfig(configSource)
  const fm = sanitizeFmConfig(fmSource, fmTemplate)

  assertCredentialFieldsAreEmpty(config)
  assertCredentialFieldsAreEmpty(fm)

  const options = { noRefs: true, lineWidth: 120, sortKeys: false }
  const banner =
    '# GitHave v2.0.0 release template. Credentials and user-specific repositories are intentionally empty.\n'
  const serialize = (value) => (banner + yaml.dump(value, options)).replace(/[ \t]+$/gm, '')
  await fs.writeFile(path.join(binDir, 'config.example.yaml'), serialize(config), 'utf8')
  await fs.writeFile(path.join(binDir, 'fm.example.yaml'), serialize(fm), 'utf8')
  console.log('Prepared sanitized v2.0.0 release YAML templates.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  await main()
}
