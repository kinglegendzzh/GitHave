import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import yaml from 'js-yaml'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function strings(value) {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (!value || typeof value !== 'object') return []
  return Object.values(value).flatMap(strings)
}

test('macOS universal build entry points remain closed for this runtime model', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'))
  const builderConfig = yaml.load(fs.readFileSync(path.join(repositoryRoot, 'electron-builder.yml'), 'utf8'))

  for (const [name, command] of Object.entries(packageJson.scripts ?? {})) {
    assert.doesNotMatch(
      `${name} ${command}`,
      /(?:build:mac:u\b|electron-builder[^\n]*--mac[^\n]*--universal|electron-builder[^\n]*--universal[^\n]*--mac)/,
      `universal macOS entry point ${name} requires a successor dual-runtime SDD and release gate`
    )
  }

  assert.ok(
    !strings(builderConfig.mac?.target).some((entry) => entry === 'universal'),
    'universal macOS targets require separate x64/arm64 runtime staging and a successor release gate'
  )
})
