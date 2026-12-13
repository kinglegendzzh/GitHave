import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/build-embed.mjs')
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-27.json'), 'utf8')
)
const { canonicalSourceLockDigest } = await import(
  pathToFileURL(path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')).href
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-10G RED: scripts/paperclip/build-embed.mjs must implement the adjacent GREEN'
)

const {
  assetIdFor,
  createEmbedBundleManifest,
  createEmbedViteConfigSource,
  parseArguments,
  verifyEmbedBundleOutput
} = await import(pathToFileURL(implementationPath).href)

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

test('recognizes Vite hashed Paperclip stylesheets as the canonical embedded stylesheet', () => {
  const stylesheet = Buffer.from('.githave-paperclip-root{isolation:isolate}\n')
  assert.equal(
    assetIdFor('assets/paperclip-embed-BEMRmD4b.css', stylesheet, 'text/css'),
    'paperclip.embed.styles'
  )
  assert.notEqual(
    assetIdFor('assets/unrelated-BEMRmD4b.css', stylesheet, 'text/css'),
    'paperclip.embed.styles'
  )
})

function fixtureInput(
  bundleBytes = Buffer.from('var __githavePaperclipCore=(()=>({mount(){},unmount(){}}))();\n')
) {
  return {
    assetFiles: [],
    bridgeVersion: 1,
    bundleBytes,
    bundleFile: 'paperclip-core.iife.js',
    lifecycleVersion: 1,
    operationCatalog: structuredClone(sourceLock.operationCatalog),
    operationSchemaRegistry: structuredClone(sourceLock.operationSchemaRegistry),
    patches: structuredClone(sourceLock.patches),
    source: {
      commit: sourceLock.source.commit,
      tree: sourceLock.source.tree
    },
    sourceLockDigest: canonicalSourceLockDigest(sourceLock)
  }
}

test('build config closes unresolved imports and executable constructors', () => {
  const source = createEmbedViteConfigSource({
    buildRoot: '/build',
    workspaceRoot: '/patched'
  })

  assert.match(source, /publicDir: false/)
  assert.match(source, /renderDynamicImport/)
  assert.match(source, /targetModuleId !== null/)
  assert.match(source, /EMBEDDED_DYNAMIC_IMPORT_DISABLED/)
  assert.match(source, /Blob: "__githavePaperclipForbiddenBlob"/)
  assert.match(source, /Function: "__githavePaperclipForbiddenFunction"/)
  assert.match(source, /EMBEDDED_EXECUTABLE_CONSTRUCTOR_DISABLED/)
  assert.match(source, /fetch: "__githavePaperclipForbiddenFetch"/)
  assert.match(source, /WebSocket: "__githavePaperclipForbiddenWebSocket"/)
  assert.match(source, /EventSource: "__githavePaperclipForbiddenEventSource"/)
  assert.match(source, /EMBEDDED_BROWSER_TRANSPORT_DISABLED/)
  assert.match(
    source,
    /"process\.env": JSON\.stringify\(\{ NODE_ENV: "production" \}\)/
  )
})

test('creates and verifies an exact self-contained IIFE manifest', () => {
  const input = fixtureInput()
  const manifest = createEmbedBundleManifest(input)

  assert.deepEqual(Object.keys(manifest), [
    'schemaVersion',
    'format',
    'source',
    'sourceLockDigest',
    'patches',
    'operationCatalog',
    'operationSchemaRegistry',
    'bundle',
    'bridgeVersion',
    'lifecycleVersion',
    'assets'
  ])
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.format, 'githave-paperclip-core-iife-v1')
  assert.deepEqual(manifest.source, input.source)
  assert.equal(manifest.sourceLockDigest, input.sourceLockDigest)
  assert.deepEqual(manifest.patches, input.patches)
  assert.deepEqual(manifest.operationCatalog, input.operationCatalog)
  assert.deepEqual(manifest.operationSchemaRegistry, input.operationSchemaRegistry)
  assert.deepEqual(manifest.bundle, {
    file: 'paperclip-core.iife.js',
    sha256: sha256(input.bundleBytes),
    size: input.bundleBytes.length
  })
  assert.equal(manifest.bridgeVersion, 1)
  assert.equal(manifest.lifecycleVersion, 1)
  assert.deepEqual(manifest.assets, [])

  assert.deepEqual(
    verifyEmbedBundleOutput({
      ...input,
      manifest
    }),
    manifest
  )
})

test('locks a canonical non-executable asset allowlist', () => {
  const stylesheet = Buffer.from('.githave-paperclip-root{isolation:isolate}\n')
  const font = Buffer.from('fixture-font')
  const input = fixtureInput()
  input.assetFiles = [
    {
      assetId: 'paperclip.embed.styles',
      bytes: stylesheet,
      file: 'assets/paperclip-embed.css',
      mimeType: 'text/css'
    },
    {
      assetId: 'paperclip.font.inter-latin',
      bytes: font,
      file: 'assets/inter-latin.woff2',
      mimeType: 'font/woff2'
    }
  ]

  const manifest = createEmbedBundleManifest(input)
  assert.deepEqual(manifest.assets, [
    {
      assetId: 'paperclip.embed.styles',
      file: 'assets/paperclip-embed.css',
      mimeType: 'text/css',
      sha256: sha256(stylesheet),
      size: stylesheet.length
    },
    {
      assetId: 'paperclip.font.inter-latin',
      file: 'assets/inter-latin.woff2',
      mimeType: 'font/woff2',
      sha256: sha256(font),
      size: font.length
    }
  ])

  const reordered = structuredClone(manifest)
  reordered.assets.reverse()
  assert.throws(
    () => verifyEmbedBundleOutput({ ...input, manifest: reordered }),
    (error) => error?.code === 'EMBED_BUNDLE_MANIFEST_INVALID'
  )
})

test('rejects executable assets, open schemas, drift, chunks and unsafe JavaScript forms', () => {
  const legal = fixtureInput()
  const manifest = createEmbedBundleManifest(legal)
  const lexicalFalsePositives = fixtureInput(
    Buffer.from(
      'var x=(()=>{const text="import(";const matcher=/import\\s*\\(/;return {import(value){return value},run(value){return this.import(value)},text,matcher}})();\n'
    )
  )
  assert.doesNotThrow(() => createEmbedBundleManifest(lexicalFalsePositives))
  const domainFetchMethods = fixtureInput(
    Buffer.from(
      'var x=(()=>{class Query{async fetch(value){return value}}const query=new Query;return{run(){return query.fetch(1)}}})();\n'
    )
  )
  assert.doesNotThrow(() => createEmbedBundleManifest(domainFetchMethods))
  const inertApiPathText = fixtureInput(
    Buffer.from(
      'var x=(()=>{const route="/api/issues";const disabled=()=>{const error=new Error("Browser transport disabled");error.code="EMBEDDED_BROWSER_TRANSPORT_DISABLED";throw error};return{route,disabled}})();\n'
    )
  )
  assert.doesNotThrow(() => createEmbedBundleManifest(inertApiPathText))
  const cases = [
    { ...legal, bundleBytes: Buffer.from('import("./chunk.js")') },
    { ...legal, bundleBytes: Buffer.from("var x=(()=>fetch('/api/issues'))();") },
    { ...legal, bundleBytes: Buffer.from("var x=(()=>fetch('opaque-id'))();") },
    { ...legal, bundleBytes: Buffer.from("var x=(()=>globalThis.fetch('opaque-id'))();") },
    { ...legal, bundleBytes: Buffer.from("var x=(()=>window['fetch']('opaque-id'))();") },
    { ...legal, bundleBytes: Buffer.from("var x=(()=>new WebSocket('/api/live'))();") },
    { ...legal, bundleBytes: Buffer.from("var x=(()=>self.EventSource('opaque-id'))();") },
    { ...legal, bundleBytes: Buffer.from('const x = new Blob([])') },
    { ...legal, bundleBytes: Buffer.from('eval("1")') },
    { ...legal, bundleBytes: Buffer.from('const x = Function("return 1")') },
    { ...legal, bundleBytes: Buffer.from('var x=(()=>process.env.NODE_ENV)();') },
    {
      ...legal,
      assetFiles: [
        {
          assetId: 'paperclip.bad.script',
          bytes: Buffer.from('alert(1)'),
          file: 'assets/plugin.js',
          mimeType: 'text/javascript'
        }
      ]
    },
    { ...legal, bundleFile: 'chunks/paperclip-core.js' }
  ]

  for (const input of cases) {
    assert.throws(
      () => createEmbedBundleManifest(input),
      (error) =>
        error?.code === 'EMBED_BUNDLE_UNSAFE' || error?.code === 'EMBED_BUNDLE_MANIFEST_INVALID'
    )
  }

  const open = structuredClone(manifest)
  open.extra = true
  assert.throws(
    () => verifyEmbedBundleOutput({ ...legal, manifest: open }),
    (error) => error?.code === 'EMBED_BUNDLE_MANIFEST_INVALID'
  )

  assert.throws(
    () =>
      verifyEmbedBundleOutput({
        ...legal,
        bundleBytes: Buffer.from(`${legal.bundleBytes.toString()} `),
        manifest
      }),
    (error) => error?.code === 'EMBED_BUNDLE_DIGEST_MISMATCH'
  )
})

test('CLI is closed to the exact offline build and verify modes', () => {
  assert.deepEqual(
    parseArguments(['--platform=darwin', '--arch=x64', '--offline', '--output=/tmp/out']),
    { arch: 'x64', mode: 'build', offline: true, output: '/tmp/out', platform: 'darwin' }
  )
  assert.deepEqual(parseArguments(['--verify=/tmp/out/paperclip-embed-manifest.json']), {
    manifest: '/tmp/out/paperclip-embed-manifest.json',
    mode: 'verify'
  })

  for (const argv of [
    [],
    ['--platform=darwin', '--arch=x64'],
    ['--platform=darwin', '--arch=x64', '--offline', '--output=/tmp/out', '--extra'],
    ['--platform=darwin', '--arch=armv7', '--offline', '--output=/tmp/out'],
    ['--verify=/tmp/out/manifest.json', '--offline']
  ]) {
    assert.throws(
      () => parseArguments(argv),
      (error) => error?.code === 'EMBED_CLI_INVALID'
    )
  }
})

test('output verification uses exact bytes rather than path claims', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-embed-contract-'))
  try {
    const input = fixtureInput()
    const manifest = createEmbedBundleManifest(input)
    const bundlePath = path.join(temporaryRoot, manifest.bundle.file)
    const manifestPath = path.join(temporaryRoot, 'paperclip-embed-manifest.json')
    fs.writeFileSync(bundlePath, input.bundleBytes)
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`)

    assert.deepEqual(
      verifyEmbedBundleOutput({
        assetFiles: [],
        bundleBytes: fs.readFileSync(bundlePath),
        bundleFile: manifest.bundle.file,
        bridgeVersion: 1,
        lifecycleVersion: 1,
        manifest: JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
        operationCatalog: input.operationCatalog,
        operationSchemaRegistry: input.operationSchemaRegistry,
        patches: input.patches,
        source: input.source,
        sourceLockDigest: input.sourceLockDigest
      }),
      manifest
    )
  } finally {
    fs.rmSync(temporaryRoot, { force: true, recursive: true })
  }
})
