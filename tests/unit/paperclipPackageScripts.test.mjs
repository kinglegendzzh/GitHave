import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'))

const expectedScripts = {
  'paperclip:acquire-source': 'node scripts/paperclip/acquire-upstream.mjs',
  'paperclip:assemble': 'node scripts/paperclip/assemble-runtime.mjs',
  'paperclip:fetch-runtime-inputs': 'node scripts/paperclip/fetch-runtime-inputs.mjs',
  'paperclip:package-artifact': 'node scripts/paperclip/package-artifact.mjs',
  'paperclip:pnpm': 'node scripts/paperclip/bootstrap-pnpm.mjs',
  'paperclip:release-gate': 'node scripts/paperclip/release-gate.mjs',
  'paperclip:release-local-mac': 'node scripts/paperclip/release-local-mac.mjs',
  'paperclip:release-platform': 'node scripts/paperclip/release-platform.mjs',
  'paperclip:status': 'node scripts/paperclip/report-status.mjs',
  'paperclip:verify-cli-compatibility': 'node src/main/paperclip/agentCliCompatibilityLock.js',
  'paperclip:verify-lint-delta': 'node scripts/paperclip/verify-lint-delta.mjs',
  'paperclip:verify-no-auto-mutation': 'node scripts/paperclip/verify-no-auto-mutation.mjs',
  'paperclip:verify-operation-catalog': 'node scripts/paperclip/verify-operation-catalog.mjs',
  'paperclip:verify-packaged-host-resources':
    'node scripts/paperclip/verify-packaged-host-resources.mjs',
  'paperclip:verify-runtime': 'node scripts/paperclip/verify-runtime.mjs',
  'paperclip:verify-runtime-manifest': 'node src/main/paperclip/runtimeManifest.js',
  'paperclip:verify-source': 'node scripts/paperclip/verify-source-lock.mjs',
  'paperclip:verify-upgrade': 'node scripts/paperclip/verify-upgrade.mjs',
  'paperclip:verify-upgrade-runtimes': 'node scripts/paperclip/verify-upgrade-runtimes.mjs',
  'paperclip:verify-upstream': 'node scripts/paperclip/verify-upstream.mjs',
  'test:paperclip:e2e': 'node scripts/paperclip/run-tests.mjs e2e',
  'test:paperclip:integration': 'node scripts/paperclip/run-tests.mjs integration',
  'test:paperclip:patches': 'node scripts/paperclip/test-patches.mjs',
  'test:paperclip:unit': 'node scripts/paperclip/run-tests.mjs unit'
}

test('maps the closed Paperclip package scripts only to fixed repository-local Node entrypoints', () => {
  const actualScripts = Object.fromEntries(
    Object.keys(expectedScripts).map((key) => [key, packageJson.scripts?.[key]])
  )
  assert.deepEqual(
    actualScripts,
    expectedScripts,
    'package.json is missing the exact Paperclip scripts'
  )

  const declaredPaperclipKeys = Object.keys(packageJson.scripts)
    .filter((key) => key.startsWith('paperclip:') || key.startsWith('test:paperclip:'))
    .sort()
  assert.deepEqual(declaredPaperclipKeys, Object.keys(expectedScripts).sort())

  for (const [key, command] of Object.entries(expectedScripts)) {
    assert.match(
      command,
      /^node (?:scripts\/paperclip\/[a-z0-9-]+\.mjs|src\/main\/paperclip\/[A-Za-z0-9]+\.js)(?: [a-z0-9]+)?$/
    )
    assert.doesNotMatch(
      command,
      /(?:^|\s)(?:npx|pnpm|corepack|npm|curl|wget)(?:\s|$)|--yes|\blatest\b|https?:\/\/|&&|\|\||[;|<>`]|\$\(/
    )
    assert.equal(command.includes('*'), false, `${key} must not use discovery globs`)
  }

  const launchableRunnerKeys = [
    'test:paperclip:unit',
    'test:paperclip:integration',
    'test:paperclip:e2e',
    'test:paperclip:patches'
  ]
  for (const key of launchableRunnerKeys) {
    const [, relativeEntrypoint] = expectedScripts[key].split(' ')
    const absoluteEntrypoint = path.join(repositoryRoot, relativeEntrypoint)
    assert.equal(fs.existsSync(absoluteEntrypoint), true, `${key} entrypoint is missing`)
    const syntaxCheck = spawnSync(process.execPath, ['--check', absoluteEntrypoint], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      shell: false
    })
    assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr)
  }
})
