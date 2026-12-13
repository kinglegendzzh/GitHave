import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const precompilerPath = path.join(
  repositoryRoot,
  'scripts/vite/precompile-i18n-locales.mjs'
)

test('precompiles locale JSON into CSP-safe vue-i18n message functions', async () => {
  const { compileLocaleJsonModule } = await import(pathToFileURL(precompilerPath))
  const moduleSource = compileLocaleJsonModule(
    JSON.stringify({
      plain: 'Hello',
      nested: { greeting: 'Hello {name}' },
      plural: 'none | one | {count} items'
    }),
    '/virtual/src/renderer/src/i18n/locales/en-US/test.json'
  )

  assert.match(moduleSource, /^const messages = \{/)
  assert.match(moduleSource, /\(ctx\) =>/)
  assert.match(moduleSource, /_named\("name"\)/)
  assert.match(moduleSource, /_plural\(/)
  assert.doesNotMatch(moduleSource, /new Function|eval\s*\(/)

  const dataUrl = `data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`
  const compiled = (await import(dataUrl)).default
  const context = {
    normalize: (parts) => parts.join(''),
    interpolate: String,
    named: (name) => ({ name: 'Ada', count: 2 })[name],
    plural: (choices) => choices[2]
  }
  assert.equal(compiled.plain(context), 'Hello')
  assert.equal(compiled.nested.greeting(context), 'Hello Ada')
  assert.equal(compiled.plural(context), '2 items')
})

test('renderer config uses the CSP-safe vue-i18n runtime and locale precompiler', () => {
  const configSource = fs.readFileSync(path.join(repositoryRoot, 'electron.vite.config.mjs'), 'utf8')

  assert.match(configSource, /vue-i18n\.runtime\.esm-bundler\.js/)
  assert.match(configSource, /precompileI18nLocales\s*\(/)
})

test('locale plugin resolves JSON imports to a virtual JavaScript module', async () => {
  const { precompileI18nLocales } = await import(pathToFileURL(precompilerPath))
  const plugin = precompileI18nLocales()
  const importer = path.join(repositoryRoot, 'src/renderer/src/i18n/index.js')
  const localePath = path.join(
    repositoryRoot,
    'src/renderer/src/i18n/locales/en-US/common.json'
  )

  const virtualId = plugin.resolveId('./locales/en-US/common.json', importer)
  assert.equal(typeof virtualId, 'string')
  assert.notEqual(virtualId, localePath)
  assert.equal(virtualId.endsWith('.json'), false)

  const moduleSource = plugin.load(virtualId)
  assert.match(moduleSource, /^const messages = \{/)
  assert.match(moduleSource, /export default messages/)
})

test('dev server allows the real target of the external node_modules symlink', () => {
  const configSource = fs.readFileSync(path.join(repositoryRoot, 'electron.vite.config.mjs'), 'utf8')

  assert.match(configSource, /realpathSync\(['"]node_modules['"]\)/)
  assert.match(configSource, /fs:\s*\{\s*allow:\s*\[[^\]]*externalNodeModulesRoot/s)
  assert.doesNotMatch(configSource, /allow:\s*\[[^\]]*['"]\/Volumes\/Lenovo/s)
})

test('renderer development server uses the dedicated strict port', () => {
  const configSource = fs.readFileSync(
    path.join(repositoryRoot, 'electron.vite.config.mjs'),
    'utf8'
  )

  assert.match(configSource, /server:\s*\{\s*port:\s*45173,\s*strictPort:\s*true,/s)
})

test('renderer styles do not request remote fonts that the CSP must reject', () => {
  const quickStart = fs.readFileSync(
    path.join(repositoryRoot, 'src/renderer/src/views3/QuickStartTimeline.vue'),
    'utf8'
  )
  assert.doesNotMatch(quickStart, /fonts\.googleapis\.com|ZCOOL\s+XiaoWei/u)
})
