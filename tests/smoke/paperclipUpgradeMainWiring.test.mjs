import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const source = fs.readFileSync(mainPath, 'utf8')

function sliceBetween(start, end) {
  const startIndex = source.indexOf(start)
  const endIndex = source.indexOf(end, startIndex + start.length)
  assert.notEqual(startIndex, -1, `missing source anchor ${start}`)
  assert.notEqual(endIndex, -1, `missing source anchor ${end}`)
  return source.slice(startIndex, endIndex)
}

test('imports and constructs the closed coordinator, Gate, registry, and platform adapters', () => {
  for (const moduleName of [
    'PaperclipUpgradeCoordinator.js',
    'PaperclipInstallerGate.js',
    'InstallerAdapter.js',
    'DarwinInstallerAdapter.js',
    'WindowsInstallerAdapter.js',
    'LinuxInstallerAdapter.js'
  ]) {
    assert.equal(source.includes(`./paperclip/${moduleName}`), true, `missing ${moduleName}`)
  }
  assert.match(source, /function createPaperclipUpgradeMainWiring\(/u)
  const wiring = sliceBetween(
    'function createPaperclipUpgradeMainWiring(',
    '// P7-UPGRADE-WIRING-END'
  )
  for (const operation of [
    'coordinator.prepareExit(',
    'coordinator.authorizeInstall(',
    'coordinator.claimInstallToken(',
    'installerGate.consume(',
    'adapterRegistry.verifyPublisher(',
    'adapterRegistry.launch(',
    'adapterRegistry.confirmHandoff('
  ]) {
    assert.equal(wiring.includes(operation), true, `missing ${operation}`)
  }
  assert.match(wiring, /descriptorDigest/u)
  assert.match(wiring, /stagedFileIdentity/u)
  assert.match(wiring, /runtimeManifestDigest/u)
})

test('does not eagerly construct a platform adapter when a closed registry is injected', () => {
  const wiring = sliceBetween(
    'function createPaperclipUpgradeMainWiring(',
    '// P7-UPGRADE-WIRING-END'
  )
  assert.match(wiring, /options\.adapterRegistry \?\?\s*\(\(\) => \{/u)
  assert.doesNotMatch(
    wiring,
    /const platformAdapter\s*=\s*options\.platformAdapter[\s\S]*const adapterRegistry\s*=\s*options\.adapterRegistry/u
  )
})

test('routes update, manual install, upgrade exit, and ordinary exit through one wiring owner', () => {
  const updateBlock = sliceBetween('function handleUpdate()', "app.on('ready'")
  for (const callsite of [
    "paperclipUpgradeMainWiring.checkForUpdates('check-update')",
    "paperclipUpgradeMainWiring.downloadAndStage('start-download')",
    "paperclipUpgradeMainWiring.authorizeAndInstall('open-mac-update')",
    "paperclipUpgradeMainWiring.authorizeAndInstall('open-mac-update-and-quit')",
    "paperclipUpgradeMainWiring.authorizeAndInstall('quit-install')"
  ]) {
    assert.equal(updateBlock.includes(callsite), true, `missing ${callsite}`)
  }
  const exitBlock = sliceBetween('async function performExit()', '// 调试函数：检查图标路径')
  assert.equal(exitBlock.includes("paperclipUpgradeMainWiring.prepareExit('ordinary-exit')"), true)
})

test('checks ordered-exit state before preventDefault and never emits install token on ordinary exit', () => {
  const beforeQuit = sliceBetween("app.on('before-quit'", "app.on('window-all-closed'")
  const orderedCheck = beforeQuit.indexOf('isInstallingUpdate || isPerformingExit')
  const prevent = beforeQuit.indexOf('event.preventDefault()')
  assert.equal(orderedCheck >= 0, true)
  assert.equal(prevent > orderedCheck, true)
  const wiring = sliceBetween(
    'function createPaperclipUpgradeMainWiring(',
    '// P7-UPGRADE-WIRING-END'
  )
  const prepareExit = wiring.slice(
    wiring.indexOf('async function prepareExit('),
    wiring.indexOf('async function authorizeAndInstall(')
  )
  assert.equal(prepareExit.includes('coordinator.prepareExit('), true)
  assert.equal(prepareExit.includes('receipt?.installAllowedToken !== null'), true)
  assert.doesNotMatch(prepareExit, /authorizeInstall|installerGate/u)
})

test('contains no direct updater install, update pathname launch, or second artifact acquisition', () => {
  const updateBlock = sliceBetween('function handleUpdate()', "app.on('ready'")
  assert.doesNotMatch(
    updateBlock,
    /quitAndInstall|quitInstall|shell\.openPath|downloadedMacDmgPath|autoUpdater\.downloadUpdate|downloadMacDmg\(/u
  )
  const wiring = sliceBetween(
    'function createPaperclipUpgradeMainWiring(',
    '// P7-UPGRADE-WIRING-END'
  )
  assert.doesNotMatch(
    wiring,
    /readdir|glob|electron-updater|downloadedPath|cache|shell\.openPath|openExternal|https?:/iu
  )
  assert.doesNotMatch(source, /autoUpdater\.quitAndInstall/u)
})

test('ordinary exit drains an attached transport and never rejects from EventEmitter callbacks', () => {
  const mutationBarrier = sliceBetween(
    'function resolvePaperclipMutationBarrier()',
    'function createUnavailableRuntimeUpgradeCoordinator()'
  )
  assert.match(mutationBarrier, /paperclipTransportBackend\.dispose\('ordinary-exit'\)/u)
  assert.match(mutationBarrier, /await\s+paperclipSidecarDrainPromise/u)

  const coordinator = sliceBetween(
    'function createUnavailableRuntimeUpgradeCoordinator()',
    'const paperclipUpgradeMainWiring ='
  )
  assert.doesNotMatch(coordinator, /UPGRADE_MUTATION_DRAIN_UNAVAILABLE/u)

  const beforeQuit = sliceBetween("app.on('before-quit'", "app.on('window-all-closed'")
  assert.doesNotMatch(beforeQuit, /await\s+performExit\(\)/u)
  const developmentExit = sliceBetween('// 开发环境下平滑退出', '/**\n * 使用跨平台方法')
  assert.match(developmentExit, /performExit\(\)\.catch/u)
})
