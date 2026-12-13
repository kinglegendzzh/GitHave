import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const rendererHtmlPath = path.join(repositoryRoot, 'src/renderer/index.html')
const rendererHtml = fs.readFileSync(rendererHtmlPath, 'utf8')
const ASSET_SOURCE = 'githave-paperclip-asset:'

function readCsp() {
  const metaTags = rendererHtml.match(/<meta\b[^>]*>/gis) ?? []
  const cspTags = metaTags.filter((tag) =>
    /http-equiv\s*=\s*["']Content-Security-Policy["']/i.test(tag)
  )
  assert.equal(cspTags.length, 1, 'renderer must have exactly one CSP meta tag')
  const contentMatch = /content\s*=\s*(["'])([\s\S]*?)\1/i.exec(cspTags[0])
  const content = contentMatch?.[2]
  assert.ok(content, 'CSP meta tag must have closed content')

  const directives = new Map()
  for (const rawDirective of content.split(';')) {
    const tokens = rawDirective.trim().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) continue
    const [name, ...sources] = tokens
    assert.equal(directives.has(name), false, `duplicate CSP directive ${name}`)
    directives.set(name, sources)
  }
  return directives
}

test('keeps scripts local and excludes eval, Blob, remote, and custom asset execution', () => {
  const directives = readCsp()
  assert.deepEqual(directives.get('default-src'), ["'self'"])
  assert.deepEqual(directives.get('script-src'), ["'self'"])
  assert.deepEqual(directives.get('worker-src'), ["'self'"])
  assert.deepEqual(directives.get('object-src'), ["'none'"])
  assert.deepEqual(directives.get('frame-src'), ['paperclip-ui:'])
  assert.equal(directives.has('script-src-elem'), false)

  const scriptAuthority = [
    ...(directives.get('script-src') ?? []),
    ...(directives.get('worker-src') ?? [])
  ]
  for (const forbidden of [
    "'unsafe-eval'",
    "'wasm-unsafe-eval'",
    'blob:',
    'data:',
    'http:',
    'https:',
    'ws:',
    'wss:',
    ASSET_SOURCE
  ]) {
    assert.equal(scriptAuthority.includes(forbidden), false, `forbidden script source ${forbidden}`)
  }
  assert.doesNotMatch(rendererHtml, /\bunsafe-eval\b|\bwasm-unsafe-eval\b/i)
})

test('allows the manifest asset scheme only for style, font, and image resources', () => {
  const directives = readCsp()
  for (const directive of ['style-src', 'font-src', 'img-src']) {
    assert.ok(
      directives.get(directive)?.includes(ASSET_SOURCE),
      `${directive} missing asset scheme`
    )
  }

  const assetDirectives = [...directives]
    .filter(([, sources]) => sources.includes(ASSET_SOURCE))
    .map(([name]) => name)
    .sort()
  assert.deepEqual(assetDirectives, ['font-src', 'img-src', 'style-src'])
  assert.equal(directives.get('style-src')?.includes("'unsafe-inline'"), true)
  assert.equal(directives.get('script-src')?.includes("'unsafe-inline'"), false)
})

test('closes executable embedding without weakening the existing connection allowlist', () => {
  const directives = readCsp()
  assert.deepEqual(directives.get('base-uri'), ["'none'"])
  assert.deepEqual(directives.get('frame-ancestors'), ["'self'"])
  assert.ok(directives.get('connect-src')?.includes("'self'"))
  assert.equal(directives.get('connect-src')?.includes(ASSET_SOURCE), false)
  assert.equal(directives.get('media-src')?.includes(ASSET_SOURCE) ?? false, false)
  assert.equal(directives.get('manifest-src')?.includes(ASSET_SOURCE) ?? false, false)
})
