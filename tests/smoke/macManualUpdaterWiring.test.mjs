import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('macOS 和 Windows 更新链路统一进入 Paperclip coordinator 与 Installer Gate', async () => {
  const [main, preload, layout, builder, metadataScript] = await Promise.all([
    readFile(path.join(root, 'src/main/index.js'), 'utf8'),
    readFile(path.join(root, 'src/preload/index.js'), 'utf8'),
    readFile(path.join(root, 'src/renderer/src/components/MainLayout.vue'), 'utf8'),
    readFile(path.join(root, 'electron-builder.yml'), 'utf8'),
    readFile(path.join(root, 'scripts/finalize-mac-release-metadata.mjs'), 'utf8')
  ])

  assert.match(main, /paperclipUpgradeMainWiring\.downloadAndStage\('start-download'\)/)
  assert.match(main, /paperclipUpgradeMainWiring\.authorizeAndInstall\('open-mac-update'\)/)
  assert.match(
    main,
    /paperclipUpgradeMainWiring\.authorizeAndInstall\('open-mac-update-and-quit'\)/
  )
  assert.match(main, /paperclipUpgradeMainWiring\.authorizeAndInstall\('quit-install'\)/)
  assert.doesNotMatch(
    main,
    /autoUpdater\.downloadUpdate|autoUpdater\.quitAndInstall|downloadMacDmg/
  )
  assert.doesNotMatch(main, /shell\.openPath\(downloadedMacDmgPath\)/)
  assert.match(preload, /openMacUpdateAndQuit/)
  assert.match(preload, /showMacUpdateInFolder/)
  assert.match(layout, /下载 Mac 安装包/)
  assert.match(layout, /打开安装包并退出/)
  assert.match(builder, /hardenedRuntime:\s*true/)
  assert.match(builder, /notarize:\s*true/)
  assert.match(metadataScript, /GITHAVE_MAC_ASSET_SUFFIX/)
  assert.match(metadataScript, /\.map\(withAssetSuffix\)/)
  assert.match(builder, /!bin\/FAISSService\/data\/\*\*/)
  assert.match(builder, /!bin\/static\/repo\/\*\*/)
})
