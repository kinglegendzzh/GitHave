import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('macOS 更新链路使用 DMG 手动安装，Windows 保留 quitAndInstall', async () => {
  const [main, preload, layout, builder, metadataScript] = await Promise.all([
    readFile(path.join(root, 'src/main/index.js'), 'utf8'),
    readFile(path.join(root, 'src/preload/index.js'), 'utf8'),
    readFile(path.join(root, 'src/renderer/src/components/MainLayout.vue'), 'utf8'),
    readFile(path.join(root, 'electron-builder.yml'), 'utf8'),
    readFile(path.join(root, 'scripts/finalize-mac-release-metadata.mjs'), 'utf8')
  ])

  assert.match(main, /process\.platform !== 'darwin'[\s\S]*autoUpdater\.downloadUpdate/)
  assert.match(main, /downloadMacDmg/)
  assert.match(main, /shell\.openPath\(downloadedMacDmgPath\)/)
  assert.match(main, /process\.platform === 'darwin'[\s\S]*mac-manual-install/)
  assert.match(preload, /openMacUpdateAndQuit/)
  assert.match(preload, /showMacUpdateInFolder/)
  assert.match(layout, /下载 Mac 安装包/)
  assert.match(layout, /打开安装包并退出/)
  assert.match(builder, /GitHave-2\.0\.0-arm64-dyldfix\.dmg/)
  assert.match(builder, /target="_blank"/)
  assert.match(metadataScript, /GITHAVE_MAC_ASSET_SUFFIX/)
  assert.match(metadataScript, /\.map\(withAssetSuffix\)/)
  assert.match(builder, /!bin\/FAISSService\/data\/\*\*/)
  assert.match(builder, /!bin\/static\/repo\/\*\*/)
})
