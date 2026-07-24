import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('Windows 更新安装可退出旧实例、强制重启并恢复主窗口', async () => {
  const main = await readFile(path.join(root, 'src/main/index.js'), 'utf8')

  assert.match(main, /let isInstallingUpdate = false/)
  assert.match(main, /let isPerformingExit = false/)
  assert.match(
    main,
    /win\.on\('close',[\s\S]*isInstallingUpdate \|\| isPerformingExit[\s\S]*event\.preventDefault\(\)/
  )
  assert.match(
    main,
    /ipcMain\.handle\('quit-install', async[\s\S]*isInstallingUpdate = true[\s\S]*await cleanupBeforeExit\(\)[\s\S]*autoUpdater\.quitAndInstall\(false, true\)/
  )
  assert.match(
    main,
    /app\.on\('before-quit',[\s\S]*if \(isInstallingUpdate \|\| isPerformingExit\)[\s\S]*return/
  )
  assert.match(
    main,
    /function focusMainWindow\(\)[\s\S]*if \(!win\.isVisible\(\)\) win\.show\(\)[\s\S]*win\.focus\(\)/
  )
})

test('Windows 后端隐藏控制台且主界面加载错误不会永久隐藏窗口', async () => {
  const main = await readFile(path.join(root, 'src/main/index.js'), 'utf8')

  assert.match(
    main,
    /const spawnOptions = \{[\s\S]*windowsHide: process\.platform === 'win32'[\s\S]*stdio: 'pipe'/
  )
  assert.match(main, /path\.join\(process\.resourcesPath, 'renderer', 'skeleton\.html'\)/)
  assert.match(
    main,
    /await initializeUserDataBin\(\)[\s\S]*catch \(error\)[\s\S]*继续加载主界面[\s\S]*win\.show\(\)/
  )
  assert.match(main, /await loadMainInterface\(win\)/)
  assert.doesNotMatch(
    main,
    /setTimeout\(async \(\) => \{[\s\S]{0,120}await loadMainInterface\(win\)/
  )
  assert.match(
    main,
    /async function loadMainInterface[\s\S]*catch \(error\)[\s\S]*win\.show\(\)[\s\S]*throw error/
  )
})
