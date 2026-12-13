import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const layoutPath = path.join(repositoryRoot, 'src/renderer/src/components/MainLayout.vue')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const preloadSource = fs.readFileSync(preloadPath, 'utf8')
const layoutSource = fs.readFileSync(layoutPath, 'utf8')
const { buildInternalWorkspaceLocation, isTrustedMainFrameEvent } = require(
  path.join(repositoryRoot, 'src/main/security/windowPolicy.js')
)

const policyContext = {
  appDocumentUrl: 'file:///Applications/GitHave.app/Contents/Resources/app.asar/out/renderer/index.html',
  devServerUrl: 'http://127.0.0.1:5173/',
  mode: 'production',
  platform: 'darwin'
}

test('Main constructs a workspace URL only from an allowlisted route', () => {
  assert.deepEqual(
    buildInternalWorkspaceLocation({ ...policyContext, route: '/finder/project%2Fsrc?rootPath=x' }),
    {
      action: 'load-internal',
      route: '/finder/project%2Fsrc?rootPath=x',
      url:
        'file:///Applications/GitHave.app/Contents/Resources/app.asar/out/renderer/index.html#/finder/project%2Fsrc?rootPath=x'
    }
  )

  for (const route of ['https://example.com/', '/unknown', '/finder/../../model']) {
    assert.throws(() => buildInternalWorkspaceLocation({ ...policyContext, route }))
  }
  assert.throws(() =>
    buildInternalWorkspaceLocation({
      ...policyContext,
      route: '/start',
      callerUrl: 'file:///tmp/injected.html'
    })
  )
})

test('trusts the same underlying main frame by stable IDs instead of wrapper identity', () => {
  const mainFrame = {
    processId: 71,
    routingId: 9,
    isDestroyed: () => false
  }
  const sender = { mainFrame }
  const sameFrameDifferentWrapper = {
    processId: 71,
    routingId: 9,
    isDestroyed: () => false
  }

  assert.equal(
    isTrustedMainFrameEvent(
      {
        sender,
        senderFrame: sameFrameDifferentWrapper,
        processId: 71,
        frameId: 9
      },
      sender
    ),
    true
  )
  assert.equal(
    isTrustedMainFrameEvent(
      {
        sender,
        senderFrame: { ...sameFrameDifferentWrapper, routingId: 10 },
        processId: 71,
        frameId: 10
      },
      sender
    ),
    false
  )
  assert.equal(
    isTrustedMainFrameEvent(
      {
        sender,
        senderFrame: null,
        processId: 72,
        frameId: 9
      },
      sender
    ),
    false
  )
})

test('preload exposes a closed workspace-tabs facade without a URL loader', () => {
  for (const method of [
    'beginTransfer',
    'claimTransfer',
    'acknowledgeTransfer',
    'detachTransfer',
    'cancelTransfer',
    'getBootstrap',
    'onTransferCompleted'
  ]) {
    assert.match(preloadSource, new RegExp(`${method}\\s*:`))
  }

  assert.match(preloadSource, /sendSync\(['"]workspace-tabs:begin['"]/)
  assert.match(preloadSource, /invoke\(['"]workspace-tabs:claim['"]/)
  assert.match(preloadSource, /invoke\(['"]workspace-tabs:detach['"]/)
  assert.doesNotMatch(preloadSource, /workspaceTabs[^}]*loadURL/s)
  assert.doesNotMatch(preloadSource, /workspaceTabs[^}]*openExternal/s)
})

test('Main binds every workspace-tabs channel and keeps window creation in Main', () => {
  for (const channel of [
    'workspace-tabs:begin',
    'workspace-tabs:claim',
    'workspace-tabs:acknowledge',
    'workspace-tabs:detach',
    'workspace-tabs:cancel',
    'workspace-tabs:bootstrap'
  ]) {
    assert.match(mainSource, new RegExp(`['"]${channel}['"]`))
  }

  const factoryStart = mainSource.indexOf('function createWorkspaceTabWindow')
  assert.ok(factoryStart >= 0, 'missing Main-owned workspace window factory')
  const factoryEnd = mainSource.indexOf('\n}', factoryStart)
  const factorySource = mainSource.slice(factoryStart, factoryEnd + 2)
  assert.match(factorySource, /new BrowserWindow\s*\(/)
  assert.match(factorySource, /buildInternalWorkspaceLocation\s*\(/)
  assert.match(factorySource, /applyWorkspaceWindowNavigationPolicy\s*\(/)
  assert.match(factorySource, /contextIsolation:\s*true/)
  assert.match(factorySource, /nodeIntegration:\s*false/)
  assert.doesNotMatch(factorySource, /loadURL\s*\(\s*(?:payload|request|input)\./)
  assert.match(mainSource, /isTrustedMainFrameEvent\(event, sender\)/)
  assert.doesNotMatch(mainSource, /event\.senderFrame\s*!==\s*sender\.mainFrame/)
  assert.match(mainSource, /entry\.win\.webContents\?\.id\s*!==\s*sender\.id/)
  assert.doesNotMatch(mainSource, /entry\.win\.webContents\s*!==\s*sender/)

  const beginHandlerStart = mainSource.indexOf("ipcMain.on('workspace-tabs:begin'")
  const beginHandlerEnd = mainSource.indexOf("\nipcMain.handle('workspace-tabs:claim'", beginHandlerStart)
  assert.ok(beginHandlerStart >= 0 && beginHandlerEnd > beginHandlerStart)
  const beginHandlerSource = mainSource.slice(beginHandlerStart, beginHandlerEnd)
  assert.equal(
    (beginHandlerSource.match(/event\.returnValue\s*=/g) || []).length,
    1,
    'sendSync handlers must assign returnValue exactly once after validation'
  )
  assert.ok(
    beginHandlerSource.indexOf('getTrustedWorkspaceWindow(event)') <
      beginHandlerSource.indexOf('event.returnValue ='),
    'trust evaluation must finish before sendSync commits its reply'
  )
})

test('renderer transfers opaque tokens and never removes the source before completion', () => {
  assert.match(layoutSource, /application\/x-githave-workspace-tab/)
  assert.match(layoutSource, /onTransferCompleted/)
  assert.match(layoutSource, /pendingTabTransfers/)
  assert.match(layoutSource, /acknowledgeTransfer/)
  assert.match(layoutSource, /paperclipResourceKind/)

  const dragEndStart = layoutSource.indexOf('async onTabDragEnd')
  const completedStart = layoutSource.indexOf('onWorkspaceTabTransferCompleted')
  assert.ok(dragEndStart >= 0 && completedStart >= 0)
  const dragEndSource = layoutSource.slice(dragEndStart, completedStart)
  assert.doesNotMatch(dragEndSource, /openTabs\.splice/)

  const completedEnd = layoutSource.indexOf('\n    },', completedStart)
  const completedSource = layoutSource.slice(completedStart, completedEnd)
  assert.match(completedSource, /openTabs\.splice/)
})

test('tab overflow reserves a physical native drag handle above the tab scroller', () => {
  assert.match(layoutSource, /class="tabs-native-drag-rail"/)
  assert.match(layoutSource, /class="empty-tabs window-drag-surface drag-region"/)
  assert.match(layoutSource, /class="tabs-window-drag-handle drag-region"/)
  assert.match(layoutSource, /\.tabs-native-drag-rail\s*\{[^}]*pointer-events:\s*auto/s)
  assert.match(layoutSource, /\.tabs-native-drag-rail\s*\{[^}]*-webkit-app-region:\s*drag/s)
  assert.match(layoutSource, /\.tabs-window-drag-handle\s*\{[^}]*-webkit-app-region:\s*drag/s)
  assert.match(layoutSource, /\.tabs-window-drag-handle\s*\{[^}]*pointer-events:\s*auto/s)
  assert.match(layoutSource, /\.tabs-viewport\s*\{[^}]*min-width:\s*0/s)
  assert.match(layoutSource, /\.tabs-viewport\s*\{[^}]*-webkit-app-region:\s*no-drag/s)
})
