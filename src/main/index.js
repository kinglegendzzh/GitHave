'use strict'

const {
  app,
  BrowserWindow,
  ipcMain,
  protocol,
  shell,
  dialog,
  Tray,
  Menu,
  globalShortcut,
  MessageChannelMain,
  screen,
  WebContentsView,
  webContents,
  session
} = require('electron')
const os = require('node:os')
const { spawn, exec, execFile, spawnSync } = require('child_process')
const crypto = require('node:crypto')
const path = require('path')
const fs = require('fs')
const { existsSync } = fs
const util = require('util')
const execAsync = util.promisify(exec)
const winston = require('winston')
const { format, transports } = winston
const { readdir, stat } = require('fs/promises')
const AdmZip = require('adm-zip')
const tar = require('tar')
const si = require('systeminformation')
import { fileTypeFromFile } from 'file-type'
import { lookup } from 'mime-types'
import { pathToFileURL } from 'node:url'
// 静态 ESM import 让 electron-vite/rollup 在构建期内联本地模块（运行时 require
// 在 ESM 主进程里不会被打进 bundle → out/main 找不到，故统一用 import）。
import { parseLogLevel, normalizeServiceTag } from './utils/logLevel.js'
import { createTokenStore, patchYamlApiToken, describeToken } from './lib/apiTokenStore.js'
import { createPortalImports, portalRequest } from './lib/portalTransfer.js'
import { syncBundledBin } from './lib/binReleaseSync.js'
import { createLocalGoService, serviceFailure } from './lib/localGoService.js'
import { FM_PORT } from './lib/localGoProbe.js'
import { buildGitHubReleasePageUrl } from './lib/macManualUpdater.js'
import { createPaperclipWorldRuntime } from './security/PaperclipWorldRuntime.js'
import { PaperclipWorldInjector } from './security/PaperclipWorldInjector.js'
import {
  buildInternalIdeLocation,
  buildInternalWorkspaceLocation,
  classifyNavigation,
  classifyWindowOpen,
  isTrustedMainFrameEvent
} from './security/windowPolicy.js'
import { WorkspaceTabTransferBroker } from './security/WorkspaceTabTransferBroker.js'
import { StartupCoordinator } from './startup/StartupCoordinator.js'
import { StartupVariantStore } from './startup/StartupVariantStore.js'
import { STARTUP_CHANNELS, STARTUP_STAGES } from './startup/startupProtocol.js'
import { installDevelopmentDevTools } from './devToolsPolicy.js'
import { PaperclipManager } from './paperclip/PaperclipManager.js'
import { PaperclipLifecyclePortAdapter } from './paperclip/PaperclipLifecyclePortAdapter.js'
import { PaperclipWorldController } from './paperclip/PaperclipWorldController.js'
import { PaperclipTransport } from './paperclip/PaperclipTransport.js'
import { ByteStreamRegistry } from './paperclip/ByteStreamRegistry.js'
import { LiveSubscriptionRegistry } from './paperclip/LiveSubscriptionRegistry.js'
import { PluginEventStreamRegistry } from './paperclip/PluginEventStreamRegistry.js'
import { TerminalStreamRegistry } from './paperclip/TerminalStreamRegistry.js'
import { PaperclipTransportRouter } from './paperclip/PaperclipTransportRouter.js'
import { createProjectedPaperclipRequest } from './paperclip/PaperclipOperationResponseProjector.js'
import { createPaperclipCoreOperationRegistry } from './paperclip/PaperclipCoreOperationRegistry.js'
import {
  PAPERCLIP_ASSET_SCHEME,
  PaperclipAssetProtocol
} from './paperclip/PaperclipAssetProtocol.js'
import {
  PAPERCLIP_UI_SCHEME,
  PaperclipUiProtocol,
  PaperclipUiWebSocketBroker
} from './paperclip/PaperclipUiProtocol.js'
import { PaperclipEmbeddedStylesheet } from './paperclip/PaperclipEmbeddedStylesheet.js'
import { bootstrapRepository } from './paperclip/bootstrapRepository.js'
import { RepoProjectBindingStore } from './paperclip/RepoProjectBindingStore.js'
import { HostBridge, HOST_BRIDGE_METHODS } from './paperclip/HostBridge.js'
import { HostResourceBroker } from './paperclip/HostResourceBroker.js'
import { WorkspaceWriteRegistry } from './paperclip/WorkspaceWriteRegistry.js'
import { SnapshotBackendRegistry } from './paperclip/SnapshotBackendRegistry.js'
import { createPlatformSnapshotBackends } from './paperclip/PlatformSnapshotBackends.js'
import { WorkspaceSnapshotLease } from './paperclip/WorkspaceSnapshotLease.js'
import { ReviewBundleBuilder } from './paperclip/ReviewBundleBuilder.js'
import { createPaperclipUpgradeCoordinator } from './paperclip/PaperclipUpgradeCoordinator.js'
import { createPaperclipInstallerGate } from './paperclip/PaperclipInstallerGate.js'
import { createInstallerAdapterRegistry } from './paperclip/InstallerAdapter.js'
import { createDarwinInstallerAdapter } from './paperclip/DarwinInstallerAdapter.js'
import { createWindowsInstallerAdapter } from './paperclip/WindowsInstallerAdapter.js'
import { createLinuxInstallerAdapter } from './paperclip/LinuxInstallerAdapter.js'
import { createMutatingOperationBarrier } from './paperclip/MutatingOperationBarrier.js'
import { createUpgradeJournal } from './paperclip/UpgradeJournal.js'
import { createPackagedRuntimeAuthority } from './paperclip/PackagedRuntimeComposition.js'
import { createPackagedRuntimeManagerDriver } from './paperclip/PackagedRuntimeManagerDriver.js'
import {
  closedPresentation as closedNativePresentation,
  createPaperclipNativeViewController
} from './paperclip/PaperclipNativeViewController.js'
import {
  createProductionPaperclipServices,
  createProductionRepositoryLookup
} from './paperclip/ProductionPaperclipServices.js'
import { createGitHaveRepositoryRequest } from './paperclip/GitHaveRepositoryApi.js'
import { createAgentToolchainMainService } from './agentToolchains/AgentToolchainMainService.js'
import { createAgentAssignmentReadinessRequest } from './agentToolchains/AgentAssignmentReadiness.js'
import {
  AGENT_TOOLCHAIN_IPC_CHANNELS,
  registerAgentToolchainIpc
} from './agentToolchains/AgentToolchainIpc.js'
import { createAgentWorkflowService } from './agentWorkflows/AgentWorkflowService.js'
import { registerAgentWorkflowIpc } from './agentWorkflows/AgentWorkflowIpc.js'
import { registerProjectMemoryIpc } from './agentWorkflows/ProjectMemory.js'
import { createPaperclipWorkflowGateway } from './agentWorkflows/PaperclipWorkflowGateway.js'
import {
  inspectRepositoryIndex,
  inspectRepositoryIndexDetails
} from './agentWorkflows/RepositoryIndexInspector.js'
import { createAgentGraphStore } from './agentGraphs/AgentGraphStore.js'
import { createAgentGraphService } from './agentGraphs/AgentGraphService.js'
import { registerAgentGraphIpc } from './agentGraphs/AgentGraphIpc.js'
import { createPaperclipGraphGateway } from './agentGraphs/PaperclipGraphGateway.js'
import { createPlanPackageAdapter } from './agentGraphs/PlanPackageAdapter.js'
import {
  createPackagedHostE2ESeeder,
  readPackagedHostE2EControl
} from './paperclip/PackagedHostE2EControl.js'
import {
  createDarwinRuntimeInspector,
  reverifyPackagedRuntimeReceipt
} from './paperclip/runtimeManifest.js'
import hostResourceContract from './paperclip/hostResourceSchemas.js'
import paperclipWorldManifest from '../../config/paperclip-world-capabilities.json'
import paperclipOperationCatalog from '../../config/paperclip-transport-operations.json'
import paperclipOperationSchemas from '../../config/paperclip-transport-schemas.json'
import paperclipAgentCliLock from '../../config/paperclip-agent-cli.lock.json'
import paperclipSourceLock from '../../vendor/paperclip/source-locks/epoch-30.json'

const coreOperationRegistry = createPaperclipCoreOperationRegistry({
  catalog: paperclipOperationCatalog,
  schemas: paperclipOperationSchemas
})

const {
  HOST_RESOURCE_METHODS: paperclipHostResourceMethods,
  decodeHostResourceValue: decodePaperclipHostResourceValue
} = hostResourceContract
const packagedHostE2EControl = readPackagedHostE2EControl(process.argv)

function createPaperclipActivationCoordinator(options = {}) {
  const isRecord = (value) =>
    value !== null &&
    typeof value === 'object' &&
    Object.prototype.toString.call(value) === '[object Object]'
  const hasExactKeys = (value, expectedKeys) => {
    if (!isRecord(value)) return false
    const actualKeys = Reflect.ownKeys(value)
    if (actualKeys.some((key) => typeof key !== 'string')) return false
    const actual = [...actualKeys].sort()
    const expected = [...expectedKeys].sort()
    return (
      actual.length === expected.length && actual.every((key, index) => key === expected[index])
    )
  }
  const isBoundedId = (value) =>
    typeof value === 'string' && value.length > 0 && value.length <= 128
  const normalizeRequestPayload = (value) => {
    if (!hasExactKeys(value, ['companyId', 'issueId', 'projectId', 'workspaceId'])) return null
    if (
      !isBoundedId(value.companyId) ||
      !isBoundedId(value.issueId) ||
      !isBoundedId(value.projectId) ||
      !isBoundedId(value.workspaceId)
    )
      return null
    return Object.freeze({
      companyId: value.companyId,
      issueId: value.issueId,
      projectId: value.projectId,
      workspaceId: value.workspaceId
    })
  }
  const requestPayloadEquals = (left, right) =>
    left !== null &&
    right !== null &&
    left.companyId === right.companyId &&
    left.issueId === right.issueId &&
    left.projectId === right.projectId &&
    left.workspaceId === right.workspaceId

  if (!hasExactKeys(options, ['createId', 'ipcMain', 'now', 'resolveBinding'])) {
    throw new TypeError('Invalid Paperclip activation coordinator options')
  }
  const { createId, ipcMain, now, resolveBinding } = options
  if (
    typeof createId !== 'function' ||
    !ipcMain ||
    typeof ipcMain.handle !== 'function' ||
    typeof ipcMain.removeHandler !== 'function' ||
    typeof now !== 'function' ||
    typeof resolveBinding !== 'function'
  ) {
    throw new TypeError('Invalid Paperclip activation coordinator options')
  }

  const challenges = new Map()
  const grants = new Map()
  const consumedClickNonces = new Set()
  const consumedClickNonceQueue = []
  const maxConsumedClickNonces = 256
  let redemptionObserver = null
  let disposed = false

  function revoke(record) {
    challenges.delete(record.challengeId)
    grants.delete(record.launchGrantId)
  }

  function purgeExpired(currentTime) {
    for (const record of challenges.values()) {
      if (record.expiresAt < currentTime) revoke(record)
    }
  }

  function issue(input) {
    if (disposed) throw new Error('Paperclip activation coordinator is closed')
    if (
      !hasExactKeys(input, [
        'activationControlId',
        'expiresAt',
        'generation',
        'grantOrSessionId',
        'instanceId',
        'intent',
        'method',
        'protocolVersion',
        'requestPayload',
        'senderFrame',
        'tabId',
        'webContents'
      ])
    ) {
      throw new TypeError('Invalid Paperclip activation binding')
    }

    const {
      activationControlId,
      expiresAt,
      generation,
      grantOrSessionId,
      instanceId,
      intent,
      method,
      protocolVersion,
      requestPayload: requestPayloadInput,
      senderFrame,
      tabId,
      webContents
    } = input
    const issuedAt = now()
    const requestPayload = normalizeRequestPayload(requestPayloadInput)
    purgeExpired(issuedAt)
    if (
      !isBoundedId(activationControlId) ||
      !Number.isSafeInteger(expiresAt) ||
      expiresAt <= issuedAt ||
      expiresAt > issuedAt + 10_000 ||
      !Number.isSafeInteger(generation) ||
      generation < 1 ||
      !isBoundedId(grantOrSessionId) ||
      !isBoundedId(instanceId) ||
      intent !== 'terminal' ||
      method !== 'host.openTerminal' ||
      protocolVersion !== 1 ||
      requestPayload === null ||
      !senderFrame ||
      !Number.isSafeInteger(senderFrame.routingId) ||
      senderFrame.routingId < 0 ||
      !isBoundedId(tabId) ||
      !webContents ||
      !Number.isSafeInteger(webContents.id) ||
      webContents.id < 1 ||
      typeof webContents.send !== 'function'
    ) {
      throw new TypeError('Invalid Paperclip activation binding')
    }

    const challengeId = createId()
    const launchGrantId = createId()
    if (
      !isBoundedId(challengeId) ||
      !isBoundedId(launchGrantId) ||
      challengeId === launchGrantId ||
      challenges.has(challengeId) ||
      grants.has(launchGrantId)
    ) {
      throw new Error('Paperclip activation identifier collision')
    }

    const record = Object.freeze({
      activationControlId,
      challengeId,
      expiresAt,
      generation,
      grantOrSessionId,
      instanceId,
      intent,
      launchGrantId,
      method,
      protocolVersion,
      requestPayload,
      senderFrame,
      senderFrameRoutingId: senderFrame.routingId,
      tabId,
      webContents,
      webContentsId: webContents.id
    })
    challenges.set(challengeId, record)
    grants.set(launchGrantId, record)
    try {
      webContents.send(
        'githave-paperclip-activation:nonce',
        Object.freeze({
          activationControlId,
          challengeId,
          generation,
          instanceId,
          method,
          protocolVersion,
          requestPayload
        })
      )
    } catch (error) {
      revoke(record)
      throw error
    }
    return Object.freeze({ activationControlId, launchGrantId })
  }

  function redeem(event, input) {
    if (
      disposed ||
      !hasExactKeys(input, [
        'activationControlId',
        'challengeId',
        'clickNonce',
        'generation',
        'instanceId',
        'method',
        'requestPayload',
        'sessionId'
      ])
    )
      return false
    if (
      !isBoundedId(input.activationControlId) ||
      !isBoundedId(input.challengeId) ||
      !isBoundedId(input.clickNonce) ||
      !Number.isSafeInteger(input.generation) ||
      input.generation < 1 ||
      !isBoundedId(input.instanceId) ||
      !isBoundedId(input.method) ||
      normalizeRequestPayload(input.requestPayload) === null ||
      !isBoundedId(input.sessionId)
    )
      return false

    const record = challenges.get(input.challengeId)
    if (!record) return false
    const currentTime = now()
    if (record.expiresAt < currentTime) {
      revoke(record)
      return false
    }
    if (
      event.senderFrame !== record.senderFrame ||
      event.sender !== record.webContents ||
      event.senderFrame.routingId !== record.senderFrameRoutingId ||
      event.sender.id !== record.webContentsId ||
      input.activationControlId !== record.activationControlId ||
      input.generation !== record.generation ||
      input.instanceId !== record.instanceId ||
      input.method !== record.method ||
      !requestPayloadEquals(normalizeRequestPayload(input.requestPayload), record.requestPayload) ||
      input.sessionId !== record.grantOrSessionId ||
      grants.get(record.launchGrantId) !== record ||
      consumedClickNonces.has(input.clickNonce)
    )
      return false

    let current
    try {
      current = resolveBinding(record)
    } catch {
      return false
    }
    if (
      !hasExactKeys(current, [
        'activationControlId',
        'generation',
        'grantOrSessionId',
        'instanceId',
        'intent',
        'requestPayload',
        'senderFrameRoutingId',
        'tabId',
        'webContentsId'
      ])
    )
      return false
    if (
      current.activationControlId !== record.activationControlId ||
      current.generation !== record.generation ||
      current.grantOrSessionId !== record.grantOrSessionId ||
      current.instanceId !== record.instanceId ||
      current.intent !== record.intent ||
      !requestPayloadEquals(
        normalizeRequestPayload(current.requestPayload),
        record.requestPayload
      ) ||
      current.senderFrameRoutingId !== record.senderFrameRoutingId ||
      current.tabId !== record.tabId ||
      current.webContentsId !== record.webContentsId
    )
      return false

    challenges.delete(input.challengeId)
    grants.delete(record.launchGrantId)
    consumedClickNonces.add(input.clickNonce)
    consumedClickNonceQueue.push(input.clickNonce)
    while (consumedClickNonceQueue.length > maxConsumedClickNonces) {
      consumedClickNonces.delete(consumedClickNonceQueue.shift())
    }
    if (redemptionObserver !== null) {
      try {
        if (redemptionObserver(record, input, event) !== true) return false
      } catch {
        return false
      }
    }
    return true
  }

  ipcMain.handle('githave-paperclip-activation:redeem', redeem)

  return Object.freeze({
    dispose: Object.freeze(() => {
      if (disposed) return
      disposed = true
      ipcMain.removeHandler(['githave-paperclip-activation', 'redeem'].join(':'))
      challenges.clear()
      grants.clear()
      consumedClickNonces.clear()
      consumedClickNonceQueue.length = 0
      redemptionObserver = null
    }),
    issue: Object.freeze(issue),
    setRedemptionObserver: Object.freeze((observer) => {
      if (observer !== null && typeof observer !== 'function') {
        throw new TypeError('Invalid Paperclip activation redemption observer')
      }
      redemptionObserver = observer
    })
  })
}

function createPaperclipHostEvent(intent, owner, grant) {
  const publicEvent = {
    entityIds: intent.entityIds,
    eventId: intent.intentId,
    generation: owner.generation,
    instanceId: owner.instanceId,
    intent: intent.intent,
    launchGrantId: intent.launchGrantId,
    revision: grant.workspaceBinding.workspaceRevision
  }
  if (intent.intent === 'terminal.pending') {
    return Object.freeze({
      ...publicEvent,
      activationControlId: grant.activationControlId
    })
  }
  return Object.freeze(publicEvent)
}

function createPaperclipHostBridgeOwner(options = {}) {
  const { activationCoordinator, hostAuthority, now, resourceBroker, win } = options
  if (
    !activationCoordinator ||
    typeof activationCoordinator.issue !== 'function' ||
    !hostAuthority ||
    typeof hostAuthority.resolveWorkspaceBinding !== 'function' ||
    typeof hostAuthority.resolveTabId !== 'function' ||
    !resourceBroker ||
    typeof resourceBroker.issueGrant !== 'function' ||
    typeof now !== 'function' ||
    !win?.webContents ||
    !Number.isSafeInteger(win.webContents.id) ||
    typeof win.webContents.send !== 'function'
  ) {
    throw new TypeError('Invalid Paperclip Host bridge owner dependencies')
  }

  const pendingIntents = new Map()
  const grants = pendingIntents
  const resourceOwners = new Map()
  const grantLifetimeMs = 10_000
  let closed = false

  function purgeExpired(currentTime) {
    for (const [launchGrantId, grant] of pendingIntents) {
      if (grant.expiresAt < currentTime) pendingIntents.delete(launchGrantId)
    }
  }

  function activationRequestPayload(entityIds) {
    return Object.freeze({
      companyId: entityIds.companyId,
      issueId: entityIds.issueId,
      projectId: entityIds.projectId,
      workspaceId: entityIds.workspaceId
    })
  }

  const bridge = new HostBridge({
    resolveWorkspaceBinding(entityIds) {
      return hostAuthority.resolveWorkspaceBinding(entityIds)
    },
    issueLaunchGrant({ intent, intentId, owner, entityIds, workspaceBinding }) {
      if (closed) throw new Error('Paperclip Host bridge owner is closed')
      const issuedAt = now()
      purgeExpired(issuedAt)
      const activationControlId = intent === 'terminal.pending' ? crypto.randomUUID() : null
      const resourceOwner = Object.freeze({
        webContentsId: owner.webContentsId,
        frameRoutingId: win.webContents.mainFrame.routingId,
        tabId: owner.tabId,
        instanceId: owner.instanceId,
        generation: owner.generation
      })
      const expiresAt = issuedAt + grantLifetimeMs
      const launchGrantId = resourceBroker.issueGrant({
        intent,
        owner: resourceOwner,
        entityIds,
        workspaceBinding,
        expiresAt,
        activation:
          intent === 'terminal.pending'
            ? {
                activationControlId,
                challengeId: activationControlId
              }
            : null
      })
      const grant = Object.freeze({
        activationControlId,
        entityIds,
        expiresAt,
        frameRoutingId: win.webContents.mainFrame.routingId,
        generation: owner.generation,
        instanceId: owner.instanceId,
        intent,
        intentId,
        launchGrantId,
        owner,
        tabId: owner.tabId,
        webContentsId: owner.webContentsId,
        workspaceBinding
      })
      grants.set(launchGrantId, grant)
      resourceOwners.set(JSON.stringify(resourceOwner), resourceOwner)
      if (intent === 'terminal.pending') {
        try {
          activationCoordinator.issue({
            activationControlId,
            expiresAt: grant.expiresAt,
            generation: owner.generation,
            grantOrSessionId: launchGrantId,
            instanceId: owner.instanceId,
            intent: 'terminal',
            method: 'host.openTerminal',
            protocolVersion: 1,
            requestPayload: activationRequestPayload(entityIds),
            senderFrame: win.webContents.mainFrame,
            tabId: owner.tabId,
            webContents: win.webContents
          })
        } catch (error) {
          pendingIntents.delete(launchGrantId)
          void resourceBroker.destroyOwner(resourceOwner)
          throw error
        }
      }
      return launchGrantId
    },
    emitHostIntent(intent, owner) {
      const grant = pendingIntents.get(intent.launchGrantId)
      if (
        closed ||
        !grant ||
        grant.intentId !== intent.intentId ||
        grant.instanceId !== owner.instanceId ||
        grant.generation !== owner.generation ||
        grant.tabId !== owner.tabId ||
        grant.webContentsId !== owner.webContentsId ||
        grant.expiresAt < now()
      ) {
        throw new Error('Paperclip Host grant is unavailable')
      }
      const publicEvent = createPaperclipHostEvent(intent, owner, grant)
      win.webContents.send('githave-paperclip-shell:host-intent', publicEvent)
    },
    createIntentId: () => crypto.randomUUID()
  })

  async function dispatchRequest(packet, context) {
    if (closed) throw new Error('Paperclip Host bridge owner is closed')
    const tabId = await hostAuthority.resolveTabId({
      generation: context.generation,
      instanceId: context.instanceId,
      webContentsId: win.webContents.id
    })
    await bridge.handle({
      method: packet.method,
      payload: packet.payload,
      owner: {
        webContentsId: win.webContents.id,
        tabId,
        instanceId: context.instanceId,
        generation: context.generation
      }
    })
    return Object.freeze({ accepted: true })
  }

  function resolveActivationBinding(record) {
    if (closed) return null
    purgeExpired(now())
    const grant = pendingIntents.get(record.grantOrSessionId)
    if (
      !grant ||
      grant.intent !== 'terminal.pending' ||
      grant.activationControlId !== record.activationControlId ||
      grant.generation !== record.generation ||
      grant.instanceId !== record.instanceId ||
      grant.tabId !== record.tabId ||
      grant.webContentsId !== record.webContentsId ||
      grant.frameRoutingId !== record.senderFrameRoutingId
    )
      return null
    return Object.freeze({
      activationControlId: grant.activationControlId,
      generation: grant.generation,
      grantOrSessionId: grant.launchGrantId,
      instanceId: grant.instanceId,
      intent: 'terminal',
      requestPayload: activationRequestPayload(grant.entityIds),
      senderFrameRoutingId: grant.frameRoutingId,
      tabId: grant.tabId,
      webContentsId: grant.webContentsId
    })
  }

  function revokeAll(reason = 'revoke') {
    void reason
    pendingIntents.clear()
    for (const owner of resourceOwners.values()) void resourceBroker.destroyOwner(owner)
    resourceOwners.clear()
  }

  function dispose(reason = 'dispose') {
    if (closed) return
    closed = true
    revokeAll(reason)
  }

  return Object.freeze({ dispatchRequest, dispose, resolveActivationBinding, revokeAll })
}

// spec-005: GitHave API token 状态机（供 fm_http spawn env + IPC 桥使用）
const apiTokenStore = createTokenStore()
let pty
try {
  pty = require('node-pty')
} catch {
  pty = null
  console.warn('node-pty is not available on this platform')
  // 使用替代方案或禁用相关功能
}

const env = process.env

console.log('platform', process.platform)

// 代理配置相关变量
let proxyConfig = {
  http: null,
  https: null,
  detected: false
}

// 系统托盘相关变量
let tray = null
let mainWindow = null
const workspaceTabTransferBroker = new WorkspaceTabTransferBroker()
const workspaceTabWindows = new Map()
let paperclipWorldRuntime = null
let paperclipTransportBackend = null
let paperclipMutationBarrier = null
let paperclipSidecarDrainPromise = null
let paperclipAssetProtocol = null
let paperclipUiProtocol = null
let paperclipUiWebSocketBroker = null
let paperclipEmbeddedStylesheet = null
let paperclipLifecycleOwner = null
let paperclipLifecycleShellCleanup = null
let paperclipHostBridgeOwner = null
let paperclipHostResourceBroker = null
let paperclipHostResourceProviders = null
let paperclipHostResourceCleanup = null
let paperclipManager = null
let paperclipManagerCreationPromise = null
let paperclipResolvedArtifact = null
let paperclipArtifactPreparation = null
let paperclipNativeViewController = null
let pendingNativePresentation = null
let paperclipBootstrapManager = null
let agentToolchainMainService = null
let agentToolchainIpcCleanup = null
let agentWorkflowMainService = null
let agentWorkflowIpcCleanup = null
let agentGraphMainService = null
let agentGraphIpcCleanup = null
let trayMenuUpdateTimer = null
let mainWindowCreationPromise = null
let quitShortcutRegistered = false
let macTrayHideInProgress = false
let macTrayHidden = false
let trayContextMenu = null
let isInstallingUpdate = false
let isPerformingExit = false

function createPaperclipUpgradeMainWiring(options) {
  const platformAdapterFactories = Object.freeze({
    darwin: createDarwinInstallerAdapter,
    linux: createLinuxInstallerAdapter,
    win32: createWindowsInstallerAdapter
  })
  const coordinator =
    options.coordinator ?? createPaperclipUpgradeCoordinator(options.coordinatorOptions)
  const installerGate =
    options.installerGate ?? createPaperclipInstallerGate(options.installerGateOptions)
  const adapterRegistry =
    options.adapterRegistry ??
    (() => {
      const platformAdapter =
        options.platformAdapter ??
        platformAdapterFactories[process.platform]?.(options.platformAdapterOptions)
      return options.adapterRegistryOptions
        ? createInstallerAdapterRegistry(options.adapterRegistryOptions)
        : platformAdapter
    })()
  const updateDriver = options.updateDriver
  const createAttempt = options.createAttempt
  if (
    !coordinator ||
    typeof coordinator.prepareExit !== 'function' ||
    typeof coordinator.authorizeInstall !== 'function' ||
    typeof coordinator.claimInstallToken !== 'function' ||
    !installerGate ||
    typeof installerGate.consume !== 'function' ||
    typeof installerGate.release !== 'function' ||
    !adapterRegistry ||
    !['verifyPublisher', 'launch', 'confirmHandoff'].every(
      (method) => typeof adapterRegistry[method] === 'function'
    ) ||
    !updateDriver ||
    typeof updateDriver.checkForUpdates !== 'function' ||
    typeof updateDriver.downloadAndStage !== 'function' ||
    typeof createAttempt !== 'function'
  ) {
    throw new TypeError('Paperclip upgrade Main wiring dependencies are invalid')
  }

  let pendingInstall = null

  async function prepareExit(reason) {
    const attempt = createAttempt(reason)
    const receipt = await coordinator.prepareExit(attempt)
    if (receipt?.installAllowedToken !== null || receipt?.status !== 'prepared_exit') {
      const error = new Error('Paperclip ordinary exit did not quiesce safely')
      error.code = 'UPGRADE_EXIT_PREPARATION_FAILED'
      throw error
    }
    await cleanupBeforeExit()
    return receipt
  }

  async function authorizeAndInstall(reason) {
    if (pendingInstall === null) {
      const error = new Error('Paperclip installer descriptor is unavailable')
      error.code = 'UPGRADE_CAPABILITY_UNSUPPORTED'
      throw error
    }
    const descriptor = pendingInstall.descriptor
    const attempt = createAttempt(reason)
    const authorization = await coordinator.authorizeInstall({
      ...attempt,
      ...pendingInstall.authorizeInput
    })
    const token = authorization.installAllowedToken
    if (
      descriptor.descriptorDigest !== pendingInstall.descriptorDigest ||
      descriptor.artifactDigest !== token.artifactDigest ||
      descriptor.runtimeManifestDigest !== token.manifestDigest ||
      descriptor.adapterId !== token.installerAdapterId ||
      descriptor.platform !== token.platform ||
      descriptor.arch !== token.arch ||
      pendingInstall.authorizeInput.userDataIdentity !== token.userDataIdentity ||
      pendingInstall.authorizeInput.runtimePolicy?.oldRuntime?.runtimeManifestDigest !==
        token.fromManifestDigest ||
      attempt.epoch !== token.writeFenceEpoch ||
      JSON.stringify(descriptor.fileIdentity) !== JSON.stringify(token.stagedFileIdentity)
    ) {
      const error = new Error('Paperclip installer descriptor binding drifted')
      error.code = 'INSTALLER_DESCRIPTOR_BINDING_MISMATCH'
      throw error
    }
    coordinator.claimInstallToken(token)
    const artifact = installerGate.consume({
      expectedBinding: {
        arch: token.arch,
        artifactDigest: token.artifactDigest,
        attemptId: token.attemptId,
        backupDigest: token.backupDigest,
        fromManifestDigest: token.fromManifestDigest,
        installerAdapterId: token.installerAdapterId,
        manifestDigest: token.manifestDigest,
        nonce: token.nonce,
        platform: token.platform,
        stagedFileIdentity: token.stagedFileIdentity,
        toSchemaVersion: token.toSchemaVersion,
        toVersion: token.toVersion,
        userDataIdentity: token.userDataIdentity,
        writeFenceEpoch: token.writeFenceEpoch
      },
      tokenPath: authorization.tokenPath
    })
    try {
      for (const result of [
        await adapterRegistry.verifyPublisher(artifact),
        await adapterRegistry.launch(artifact),
        await adapterRegistry.confirmHandoff(artifact)
      ]) {
        if (result?.status !== 'Supported') {
          const error = new Error('Paperclip installer adapter rejected handoff')
          error.code = 'UPGRADE_CAPABILITY_UNSUPPORTED'
          throw error
        }
      }
      isInstallingUpdate = true
      return Object.freeze({ started: true })
    } finally {
      installerGate.release(artifact)
    }
  }

  async function checkForUpdates(reason) {
    return updateDriver.checkForUpdates(Object.freeze({ reason }))
  }

  async function downloadAndStage(reason) {
    const staged = await updateDriver.downloadAndStage(Object.freeze({ reason }))
    if (
      !staged ||
      typeof staged !== 'object' ||
      !staged.descriptor ||
      staged.descriptor.descriptorDigest !== staged.descriptorDigest ||
      !staged.authorizeInput
    ) {
      const error = new Error('Paperclip staged installer descriptor is invalid')
      error.code = 'INSTALLER_DESCRIPTOR_BINDING_MISMATCH'
      throw error
    }
    pendingInstall = Object.freeze(staged)
    return Object.freeze({
      descriptorDigest: staged.descriptorDigest,
      status: 'staged'
    })
  }

  return Object.freeze({ authorizeAndInstall, checkForUpdates, downloadAndStage, prepareExit })
}
// P7-UPGRADE-WIRING-END

function paperclipUpgradeUnsupported() {
  const error = new Error('In-app upgrade has no eligible prior release artifact')
  error.code = 'UPGRADE_CAPABILITY_UNSUPPORTED'
  error.reason = 'first_paperclip_release_no_prior_artifact'
  throw error
}

function resolvePaperclipMutationBarrier() {
  if (paperclipMutationBarrier !== null) return paperclipMutationBarrier
  paperclipMutationBarrier = createMutatingOperationBarrier({
    operationCatalog: paperclipOperationCatalog,
    sidecarGate: {
      close() {
        if (paperclipSidecarDrainPromise !== null) return
        if (paperclipTransportBackend === null) {
          paperclipSidecarDrainPromise = Promise.resolve()
          return
        }
        paperclipSidecarDrainPromise = Promise.resolve(
          paperclipTransportBackend.dispose('ordinary-exit')
        )
        paperclipTransportBackend = null
      },
      async waitForDrain() {
        if (paperclipSidecarDrainPromise === null) {
          throw new Error('Paperclip drain was not started')
        }
        await paperclipSidecarDrainPromise
      }
    }
  })
  return paperclipMutationBarrier
}

function createUnavailableRuntimeUpgradeCoordinator() {
  let coordinator = null
  function resolveCoordinator() {
    if (coordinator !== null) return coordinator
    const upgradeRoot = path.join(app.getPath('userData'), 'paperclip', 'upgrade')
    const stagingRoot = path.join(upgradeRoot, 'staging')
    fs.mkdirSync(stagingRoot, { mode: 0o700, recursive: true })
    const journal = createUpgradeJournal({
      journalPath: path.join(upgradeRoot, 'upgrade-journal.json')
    })
    coordinator = createPaperclipUpgradeCoordinator({
      backupService: {
        backup: paperclipUpgradeUnsupported
      },
      journal,
      lifecycle: {
        inspectBlockers() {
          return Object.freeze({
            activeRunCount: 0,
            handActive: false,
            snapshotLeaseActive: false
          })
        },
        stop: stopPaperclipManagerForExit
      },
      mutatingBarrier: resolvePaperclipMutationBarrier(),
      stagingRoot
    })
    return coordinator
  }
  return Object.freeze({
    authorizeInstall: paperclipUpgradeUnsupported,
    claimInstallToken: paperclipUpgradeUnsupported,
    prepareExit(input) {
      return resolveCoordinator().prepareExit(input)
    }
  })
}

const paperclipUpgradeMainWiring = createPaperclipUpgradeMainWiring({
  adapterRegistry: Object.freeze({
    confirmHandoff: paperclipUpgradeUnsupported,
    launch: paperclipUpgradeUnsupported,
    verifyPublisher: paperclipUpgradeUnsupported
  }),
  coordinator: createUnavailableRuntimeUpgradeCoordinator(),
  createAttempt(reason) {
    return Object.freeze({
      attemptId: `${reason}-${crypto.randomUUID()}`,
      epoch: Date.now(),
      timeoutMs: 30_000
    })
  },
  installerGate: Object.freeze({
    consume: paperclipUpgradeUnsupported,
    release: () => false
  }),
  updateDriver: Object.freeze({
    checkForUpdates: paperclipUpgradeUnsupported,
    downloadAndStage: paperclipUpgradeUnsupported
  })
})

const paperclipActivationCoordinator = createPaperclipActivationCoordinator({
  createId: () => crypto.randomUUID(),
  ipcMain,
  now: Date.now,
  resolveBinding: (record) => paperclipHostBridgeOwner?.resolveActivationBinding(record) ?? null
})

app.once('will-quit', () => {
  paperclipActivationCoordinator.dispose()
  agentToolchainIpcCleanup?.()
  agentToolchainIpcCleanup = null
  agentWorkflowIpcCleanup?.()
  agentWorkflowIpcCleanup = null
  disposeProjectMemory()
  agentGraphIpcCleanup?.()
  agentGraphIpcCleanup = null
})

// P2/P3 binds this Main-only lazy trigger only after the actual runtime receipt and artifact agree.
async function ensurePaperclipManagerReady(receipt, driver) {
  if (paperclipManager === null && paperclipManagerCreationPromise === null) {
    paperclipManagerCreationPromise = Promise.resolve()
      .then(() => {
        const manager = PaperclipManager.create(receipt, driver)
        paperclipManager = manager
        return manager
      })
      .catch((error) => {
        paperclipManagerCreationPromise = null
        throw error
      })
  }
  const manager = paperclipManager ?? (await paperclipManagerCreationPromise)
  await manager.ensureReady()
  return manager
}

async function stopPaperclipManagerForExit() {
  if (paperclipHostResourceProviders !== null) {
    await paperclipHostResourceProviders.dispose()
    paperclipHostResourceProviders = null
  }
  const manager =
    paperclipManager ??
    (paperclipManagerCreationPromise === null ? null : await paperclipManagerCreationPromise)
  if (manager === null) return
  await manager.stop()
  paperclipManager = null
  paperclipManagerCreationPromise = null
  paperclipBootstrapManager = null
}

function authorizeAgentToolchainSender(event) {
  return (
    mainWindow !== null &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  )
}

function resolveAgentToolchainMainService() {
  if (agentToolchainMainService !== null) return agentToolchainMainService
  const resourceRoot = app.isPackaged ? process.resourcesPath : app.getAppPath()
  const repositoryRoot = app.isPackaged ? resourceRoot : app.getAppPath()
  agentToolchainMainService = createAgentToolchainMainService({
    repositoryRoot,
    resourceRoot,
    userDataRoot: app.getPath('userData'),
    ccSwitchCoreRoot:
      !app.isPackaged && typeof process.env.GITHAVE_CC_SWITCH_CORE_ROOT === 'string'
        ? process.env.GITHAVE_CC_SWITCH_CORE_ROOT
        : undefined,
    paperclipProbe: async () => (await preparePaperclipWorldArtifact()) !== null,
    paperclipMetadata: {
      version: paperclipSourceLock.source.commit.slice(0, 12),
      license: 'MIT',
      diskBytes: null,
      lastVerifiedAt: null
    },
    compatibilityLock: paperclipAgentCliLock,
    openPath: (targetPath) => shell.openPath(targetPath),
    requestIdFactory: () => crypto.randomUUID(),
    onProgress(event) {
      if (mainWindow === null || mainWindow.isDestroyed()) return
      mainWindow.webContents.send(AGENT_TOOLCHAIN_IPC_CHANNELS.progress, event)
    }
  })
  return agentToolchainMainService
}

agentToolchainIpcCleanup = registerAgentToolchainIpc({
  ipcMain,
  authorizeSender: authorizeAgentToolchainSender,
  controller: Object.freeze({
    list: () => resolveAgentToolchainMainService().controller.list(),
    mutate: (input) => resolveAgentToolchainMainService().controller.mutate(input),
    readCcSwitch: (input) => resolveAgentToolchainMainService().controller.readCcSwitch(input),
    mutateCcSwitch: (input) => resolveAgentToolchainMainService().controller.mutateCcSwitch(input)
  })
})

function resolveAgentWorkflowMainService() {
  if (agentWorkflowMainService !== null) return agentWorkflowMainService
  const repositoryLookup = createProductionRepositoryLookup(createGitHaveRepositoryRequest())
  agentWorkflowMainService = createAgentWorkflowService({
    repositoryLookup,
    indexInspector: inspectRepositoryIndex,
    toolchainController: resolveAgentToolchainMainService().controller,
    paperclipGateway: Object.freeze({
      async createAndRun(input) {
        const resolved = await preparePaperclipWorldArtifact()
        if (resolved === null) {
          const error = new Error('Paperclip workflow runtime is unavailable')
          error.code = 'AGENT_WORKFLOW_PAPERCLIP_UNAVAILABLE'
          throw error
        }
        const bootstrapManager = resolvePaperclipBootstrapManager(resolved)
        return createPaperclipWorkflowGateway({
          bootstrapManager,
          managerDriver: resolved.managerDriver
        }).createAndRun(input)
      }
    })
  })
  return agentWorkflowMainService
}

agentWorkflowIpcCleanup = registerAgentWorkflowIpc({
  ipcMain,
  authorizeSender: authorizeAgentToolchainSender,
  service: Object.freeze({
    snapshot: () => resolveAgentWorkflowMainService().snapshot(),
    createTask: (input) => resolveAgentWorkflowMainService().createTask(input)
  })
})

const disposeProjectMemory = registerProjectMemoryIpc({
  ipcMain,
  authorizeSender: authorizeAgentToolchainSender,
  lookup: (id) => createProductionRepositoryLookup(createGitHaveRepositoryRequest()).getById(id),
  async chooseFile() {
    const selected = await dialog.showOpenDialog(mainWindow, {
      title: 'DeepMemory',
      properties: ['openFile', 'noResolveAliases', 'dontAddToRecent'],
      filters: [{ name: 'DeepMemory', extensions: ['jsonl', 'json'] }]
    })
    return selected.canceled ? null : selected.filePaths[0]
  }
})

function resolveAgentGraphMainService() {
  if (agentGraphMainService !== null) return agentGraphMainService
  const repositoryLookup = createProductionRepositoryLookup(createGitHaveRepositoryRequest())
  const graphStore = createAgentGraphStore({
    rootDirectory: path.join(app.getPath('userData'), 'agent-graphs')
  })
  agentGraphMainService = createAgentGraphService({
    repositoryLookup,
    indexInspector: inspectRepositoryIndex,
    toolchainController: resolveAgentToolchainMainService().controller,
    graphStore,
    planPackageAdapter: createPlanPackageAdapter(),
    paperclipGateway: Object.freeze({
      async runGraph(input) {
        const resolved = await preparePaperclipWorldArtifact()
        if (resolved === null) {
          const error = new Error('Paperclip graph runtime is unavailable')
          error.code = 'AGENT_GRAPH_PAPERCLIP_UNAVAILABLE'
          throw error
        }
        return createPaperclipGraphGateway({
          bootstrapManager: resolvePaperclipBootstrapManager(resolved),
          managerDriver: resolved.managerDriver
        }).runGraph(input)
      }
    })
  })
  return agentGraphMainService
}

agentGraphIpcCleanup = registerAgentGraphIpc({
  ipcMain,
  authorizeSender: authorizeAgentToolchainSender,
  service: Object.freeze({
    getForRepository: (input) => resolveAgentGraphMainService().getForRepository(input),
    save: (input) => resolveAgentGraphMainService().save(input),
    run: (input) => resolveAgentGraphMainService().run(input),
    importPlanPackage: (input) => resolveAgentGraphMainService().importPlanPackage(input),
    exportPlanPackage: (input) => resolveAgentGraphMainService().exportPlanPackage(input),
    importWayfinderTickets: (input) => resolveAgentGraphMainService().importWayfinderTickets(input)
  })
})

async function stopAgentToolchainMainServiceForExit() {
  const service = agentToolchainMainService
  agentToolchainMainService = null
  await service?.stop()
}

async function disposePaperclipNativeView() {
  pendingNativePresentation = null
  const controller = paperclipNativeViewController
  paperclipNativeViewController = null
  await controller?.dispose()
}

ipcMain.handle('githave-paperclip-native-view:set-presentation', async (event, input) => {
  if (
    mainWindow === null ||
    mainWindow.isDestroyed() ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame
  ) {
    const error = new Error('Paperclip native view sender is invalid')
    error.code = 'PAPERCLIP_NATIVE_VIEW_SENDER_INVALID'
    throw error
  }
  const presentation = closedNativePresentation(input)
  pendingNativePresentation = presentation
  if (!presentation.active) {
    return paperclipNativeViewController?.setPresentation(presentation) ?? presentation
  }
  const parent = mainWindow
  const stale = () =>
    pendingNativePresentation !== presentation || mainWindow !== parent || parent.isDestroyed()
  const resolved = await preparePaperclipWorldArtifact()
  if (stale()) return presentation
  if (resolved === null) {
    const error = new Error('Paperclip native view runtime is unavailable')
    error.code = 'PAPERCLIP_NATIVE_VIEW_RUNTIME_UNAVAILABLE'
    throw error
  }
  await ensurePaperclipManagerReady(resolved.managerReceipt, resolved.managerDriver)
  if (stale()) return presentation
  if (paperclipNativeViewController === null) {
    paperclipNativeViewController = createPaperclipNativeViewController({
      createSession: () =>
        session.fromPartition('githave-paperclip-professional', { cache: false }),
      createView: ({ webPreferences }) => new WebContentsView({ webPreferences }),
      managerDriver: resolved.managerDriver,
      parentWindow: parent
    })
  }
  return paperclipNativeViewController.setPresentation(presentation)
})

function createPaperclipBootstrapManager(resolved, manager) {
  const { packagedHostE2ESeeder, paperclipAdmin, repositoryLookup } = resolved
  const bindingDirectory = path.join(app.getPath('userData'), 'paperclip')
  const bindingStorePath = path.join(bindingDirectory, 'repo-project-bindings.json')
  let bindingStore = null
  let bootstrapPromise = null
  let bootstrapReceipt = null
  let packagedHostE2ESeeded = false

  async function bootstrapActiveRepository(repoId) {
    if (bootstrapReceipt?.repoId === repoId) return bootstrapReceipt
    if (bootstrapPromise !== null) {
      const pendingResult = await bootstrapPromise
      if (pendingResult.repoId === repoId) return pendingResult
    }

    bootstrapPromise = Promise.resolve().then(async () => {
      if (bindingStore === null) {
        fs.mkdirSync(bindingDirectory, { mode: 0o700, recursive: true })
        bindingStore = RepoProjectBindingStore.open({ filePath: bindingStorePath })
      }
      const result = await bootstrapRepository(
        { repoId },
        {
          bindingStore,
          paperclipAdmin,
          repositoryLookup
        }
      )
      if (result.status !== 'ready') {
        const error = new Error('Paperclip repository binding requires confirmation')
        error.code = 'PAPERCLIP_BINDING_CONFIRMATION_REQUIRED'
        throw error
      }
      const availableRepoIds =
        typeof repositoryLookup.listAvailableRepoIds === 'function'
          ? await repositoryLookup.listAvailableRepoIds()
          : [repoId]
      for (const candidateRepoId of availableRepoIds) {
        if (candidateRepoId === repoId) continue
        try {
          const candidate = await bootstrapRepository(
            { repoId: candidateRepoId },
            {
              bindingStore,
              paperclipAdmin,
              repositoryLookup
            }
          )
          if (candidate.status !== 'ready') {
            console.warn('[Paperclip] repository binding needs confirmation', {
              reason: candidate.reason,
              repoId: candidateRepoId
            })
          }
        } catch (error) {
          console.warn('[Paperclip] skipped unavailable repository binding', {
            code: error?.code ?? 'PAPERCLIP_REPOSITORY_BINDING_FAILED',
            repoId: candidateRepoId
          })
        }
      }
      if (!packagedHostE2ESeeded) {
        await packagedHostE2ESeeder.seed(result)
        packagedHostE2ESeeded = true
      }
      bootstrapReceipt = result
      return result
    })

    const activePromise = bootstrapPromise
    try {
      return await activePromise
    } finally {
      if (bootstrapPromise === activePromise) bootstrapPromise = null
    }
  }

  return Object.freeze({
    async navigateGovernance(view, companyId) {
      if (!paperclipNativeViewController || bootstrapReceipt?.companyId !== companyId) {
        const error = new Error('The active workspace is not available')
        error.code = 'PAPERCLIP_NATIVE_VIEW_UNAVAILABLE'
        throw error
      }
      return paperclipNativeViewController.navigateGovernance(view, companyId)
    },
    async ensureRepository(repoId) {
      await manager.ensureReady()
      return bootstrapActiveRepository(repoId)
    },
    async ensureReady() {
      const readyStatus = await manager.ensureReady()
      const repoId = await repositoryLookup.getActiveRepoId()
      const result = await bootstrapActiveRepository(repoId)
      return Object.freeze({
        ...readyStatus,
        companyId: result.companyId,
        projectId: result.projectId
      })
    }
  })
}

function resolvePaperclipBootstrapManager(resolved) {
  if (paperclipBootstrapManager !== null) return paperclipBootstrapManager
  paperclipBootstrapManager = createPaperclipBootstrapManager(resolved, {
    async ensureReady() {
      const instance = await ensurePaperclipManagerReady(
        resolved.managerReceipt,
        resolved.managerDriver
      )
      return instance.getStatus()
    }
  })
  return paperclipBootstrapManager
}

function resolvePaperclipWorldArtifact() {
  return paperclipResolvedArtifact
}

async function preparePaperclipWorldArtifact() {
  if (paperclipResolvedArtifact !== null) return paperclipResolvedArtifact
  if (paperclipArtifactPreparation !== null) return paperclipArtifactPreparation
  paperclipArtifactPreparation = Promise.resolve().then(async () => {
    if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(process.arch)) return null
    const runtimeRoot = app.isPackaged
      ? path.join(process.resourcesPath, 'paperclip-runtime')
      : path.join(
          app.getAppPath(),
          '.paperclip-dist',
          `${process.platform}-${process.arch}`,
          'runtime'
        )
    const userDataRoot = path.join(app.getPath('userData'), 'paperclip', 'runtime')
    fs.mkdirSync(userDataRoot, { mode: 0o700, recursive: true })
    const inspectExecutable = createDarwinRuntimeInspector(({ command, args }) => {
      const child = spawnSync(command, args, {
        cwd: runtimeRoot,
        encoding: 'utf8',
        env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
        maxBuffer: 64 * 1024 * 1024,
        shell: false
      })
      if (child.error !== undefined || child.status !== 0) {
        const error = new Error('Paperclip executable identity inspection failed')
        error.code = 'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH'
        throw error
      }
      return Object.freeze({ stdout: child.stdout ?? '', stderr: child.stderr ?? '' })
    }, process.arch)
    const composeAuthority = () =>
      createPackagedRuntimeAuthority({
        arch: process.arch,
        catalog: paperclipOperationCatalog,
        inspectExecutable,
        platform: process.platform,
        registry: paperclipOperationSchemas,
        runtimeRoot,
        sourceLock: paperclipSourceLock,
        worldManifest: paperclipWorldManifest
      })
    const authority = await composeAuthority()
    const managedCliAuthority = resolveAgentToolchainMainService().managedCliAuthority
    const managerDriver = createPackagedRuntimeManagerDriver({
      catalog: paperclipOperationCatalog,
      managedCliAuthority,
      receipt: authority.managerReceipt,
      reverifyRuntime: async () =>
        reverifyPackagedRuntimeReceipt({
          receipt: authority.managerReceipt,
          runtimeRoot
        }),
      runtimeManifest: authority.runtimeManifest,
      runtimeRoot,
      sourceLock: paperclipSourceLock,
      userDataRoot
    })
    const unavailableStream = () => {
      const error = new Error('Paperclip streaming transport is unavailable')
      error.code = 'PORT_CLOSED'
      throw error
    }
    const transportDriver = Object.freeze({
      request: managerDriver.requestSidecar.bind(managerDriver),
      openByteStream: unavailableStream,
      connectLive: unavailableStream,
      connectPlugin: unavailableStream,
      openTerminal: unavailableStream
    })
    const services = createProductionPaperclipServices({
      arch: process.arch,
      filesystem: 'apfs',
      gitHaveRequest: createGitHaveRepositoryRequest(),
      managerDriver,
      platform: process.platform,
      pty
    })
    const packagedHostE2ESeeder = createPackagedHostE2ESeeder({
      control: packagedHostE2EControl,
      managerDriver,
      now: Date.now,
      repositoryLookup: services.repositoryLookup,
      receiptPath: path.join(app.getPath('userData'), 'paperclip', 'packaged-e2e-seed.json')
    })
    const embedManifestPath = path.join(runtimeRoot, 'ui', 'paperclip-embed-manifest.json')
    const embedManifest = JSON.parse(fs.readFileSync(embedManifestPath, 'utf8'))
    const plugins = authority.runtimeManifest.coreExecutablePlugins
    const pluginAuthority = Object.freeze({
      runtimeLock: structuredClone(plugins),
      runtimeManifest: structuredClone(plugins),
      sourceLock: structuredClone(paperclipSourceLock.coreExecutablePlugins)
    })
    paperclipResolvedArtifact = Object.freeze({
      ...authority,
      ...services,
      packagedHostE2ESeeder,
      embedManifest,
      managerDriver,
      pluginAuthority,
      transportDriver
    })
    return paperclipResolvedArtifact
  })
  try {
    return await paperclipArtifactPreparation
  } finally {
    paperclipArtifactPreparation = null
  }
}

function createPaperclipHostResourceProviders(resolved) {
  const {
    terminalAdapter,
    opaqueFileResolver,
    reviewResolver,
    snapshotDriver,
    processController,
    gitExecutable,
    commandRunner,
    trustedProducerCatalog
  } = resolved.hostResources
  if (
    !terminalAdapter ||
    !['open', 'write', 'resize', 'subscribe', 'close'].every(
      (method) => typeof terminalAdapter[method] === 'function'
    ) ||
    !opaqueFileResolver ||
    !['list', 'read'].every((method) => typeof opaqueFileResolver[method] === 'function') ||
    !reviewResolver ||
    typeof reviewResolver.resolve !== 'function' ||
    !snapshotDriver ||
    !processController ||
    typeof processController.terminateAndWait !== 'function' ||
    typeof gitExecutable !== 'string' ||
    !path.isAbsolute(gitExecutable) ||
    typeof commandRunner !== 'function' ||
    !Array.isArray(trustedProducerCatalog)
  ) {
    throw new TypeError('Invalid Paperclip Host resource provider dependencies')
  }

  const writeRegistry = new WorkspaceWriteRegistry()
  const snapshotBackendRegistry = new SnapshotBackendRegistry({
    backends: createPlatformSnapshotBackends({ driver: snapshotDriver })
  })
  const workspaceSnapshotLease = new WorkspaceSnapshotLease({
    processController,
    snapshotBackendRegistry,
    writeRegistry
  })
  const reviewBundleBuilder = new ReviewBundleBuilder({
    commandRunner,
    gitExecutable,
    idFactory: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
    trustedProducerCatalog,
    workspaceSnapshotLease
  })
  let disposed = false

  const terminalProvider = Object.freeze({
    open(trustedBinding) {
      return terminalAdapter.open(trustedBinding)
    },
    write(handle, data) {
      return terminalAdapter.write(handle, data)
    },
    resize(handle, cols, rows) {
      return terminalAdapter.resize(handle, cols, rows)
    },
    subscribe(handle, listener) {
      return terminalAdapter.subscribe(handle, listener)
    },
    close(handle) {
      return terminalAdapter.close(handle)
    }
  })
  const fileProvider = Object.freeze({
    list(trustedBinding, parentAuthority, cursor, limit) {
      return opaqueFileResolver.list(trustedBinding, parentAuthority, cursor, limit)
    },
    read(trustedBinding, fileAuthority, offset, limit) {
      return opaqueFileResolver.read(trustedBinding, fileAuthority, offset, limit)
    }
  })
  const reviewProvider = Object.freeze({
    async get(trustedBinding) {
      const buildInput = await reviewResolver.resolve(trustedBinding)
      writeRegistry.bindWorkspace({
        epoch: buildInput.snapshotRequest.epoch,
        ownerId: buildInput.snapshotRequest.ownerId,
        workspaceId: buildInput.snapshotRequest.workspaceId
      })
      return reviewBundleBuilder.build(buildInput)
    }
  })

  return Object.freeze({
    fileProvider,
    reviewProvider,
    terminalProvider,
    async dispose() {
      if (disposed) return
      disposed = true
      await Promise.allSettled([
        typeof terminalAdapter.dispose === 'function' ? terminalAdapter.dispose() : null,
        typeof opaqueFileResolver.dispose === 'function' ? opaqueFileResolver.dispose() : null,
        typeof reviewResolver.dispose === 'function' ? reviewResolver.dispose() : null
      ])
    }
  })
}

function detachPaperclipAssetProtocol(reason) {
  if (paperclipAssetProtocol === null) return false
  protocol.unhandle(PAPERCLIP_ASSET_SCHEME)
  paperclipAssetProtocol.dispose(reason)
  paperclipAssetProtocol = null
  return true
}

function attachPaperclipAssetProtocol() {
  if (paperclipAssetProtocol !== null) {
    detachPaperclipAssetProtocol('replace-runtime')
  }
  const resolved = resolvePaperclipWorldArtifact()
  if (resolved === null) return null
  const assetProtocol = new PaperclipAssetProtocol({
    manifest: resolved.embedManifest,
    runtimeRoot: resolved.runtimeRoot
  })
  protocol.handle(PAPERCLIP_ASSET_SCHEME, (request) => assetProtocol.handle(request))
  paperclipAssetProtocol = assetProtocol
  return assetProtocol
}

async function detachPaperclipUiProtocol(reason) {
  void reason
  const activeProtocol = paperclipUiProtocol
  const activeBroker = paperclipUiWebSocketBroker
  paperclipUiProtocol = null
  paperclipUiWebSocketBroker = null
  if (activeProtocol !== null) {
    protocol.unhandle(PAPERCLIP_UI_SCHEME)
    activeProtocol.dispose()
  }
  if (activeBroker !== null) await activeBroker.dispose()
  return activeProtocol !== null || activeBroker !== null
}

async function attachPaperclipUiProtocol() {
  if (paperclipUiProtocol !== null || paperclipUiWebSocketBroker !== null) {
    await detachPaperclipUiProtocol('replace-runtime')
  }
  const resolved = resolvePaperclipWorldArtifact()
  if (resolved === null) return null
  const webSocketModulePath = path.join(
    resolved.runtimeRoot,
    'server',
    'node_modules',
    'ws',
    'wrapper.mjs'
  )
  const webSocketRecord = resolved.runtimeManifest.files.find(
    (file) => file.path === 'server/node_modules/ws/wrapper.mjs'
  )
  if (!webSocketRecord || webSocketRecord.kind !== 'runtime-file') {
    const error = new Error('Verified Paperclip WebSocket runtime is unavailable')
    error.code = 'PAPERCLIP_UI_BROKER_INVALID'
    throw error
  }
  const { WebSocket, WebSocketServer } = await import(pathToFileURL(webSocketModulePath).href)
  const broker = new PaperclipUiWebSocketBroker({
    WebSocket,
    WebSocketServer,
    openUpstream: (request) => resolved.managerDriver.openNativeUiWebSocket(request)
  })
  const brokerUrl = await broker.start()
  try {
    const uiProtocol = new PaperclipUiProtocol({
      brokerUrl,
      managerDriver: resolved.managerDriver,
      manifest: resolved.runtimeManifest,
      runtimeRoot: resolved.runtimeRoot
    })
    protocol.handle(PAPERCLIP_UI_SCHEME, (request) => uiProtocol.handle(request))
    paperclipUiWebSocketBroker = broker
    paperclipUiProtocol = uiProtocol
    return uiProtocol
  } catch (error) {
    await broker.dispose()
    throw error
  }
}

function createPaperclipTransportBackend(options) {
  const {
    manager,
    manifest,
    mutationBarrier,
    operationAuthority,
    pluginAuthority,
    sendPacket,
    transportDriver
  } = options
  if (!mutationBarrier || typeof mutationBarrier.runMain !== 'function') {
    const error = new Error('Paperclip mutation barrier is unavailable')
    error.code = 'UPGRADE_MUTATION_DRAIN_UNAVAILABLE'
    throw error
  }
  let readinessSnapshot = null
  let readinessExpiresAt = 0
  let readinessInFlight = null
  const readinessRequestUpstream = createAgentAssignmentReadinessRequest(
    transportDriver.request.bind(transportDriver),
    async () => {
      const now = Date.now()
      if (readinessSnapshot !== null && now < readinessExpiresAt) return readinessSnapshot
      if (readinessInFlight !== null) return readinessInFlight
      let requestedSnapshot
      try {
        requestedSnapshot = resolveAgentToolchainMainService().controller.list()
      } catch {
        return Object.freeze({ tools: Object.freeze([]) })
      }
      readinessInFlight = Promise.resolve(requestedSnapshot)
        .then((snapshot) => {
          readinessSnapshot = snapshot
          readinessExpiresAt = Date.now() + 2000
          return snapshot
        })
        .catch(() => Object.freeze({ tools: Object.freeze([]) }))
        .finally(() => {
          readinessInFlight = null
        })
      return readinessInFlight
    }
  )
  const projectedRequestUpstream = createProjectedPaperclipRequest(
    readinessRequestUpstream,
    coreOperationRegistry
  )
  const requestUpstream = (descriptor) => {
    let activeHandle = null
    const response = mutationBarrier.runMain(descriptor.operationId, async () => {
      activeHandle = projectedRequestUpstream(descriptor)
      return activeHandle.response
    })
    return Object.freeze({
      cancel(reason) {
        activeHandle?.cancel(reason)
      },
      response
    })
  }
  const requestTransport = new PaperclipTransport({
    manifest,
    operationAuthority,
    manager: manager,
    requestUpstream: requestUpstream,
    maxActiveHandles: 64
  })
  const byteStreams = new ByteStreamRegistry({
    manifest,
    operationAuthority,
    openUpstream: transportDriver.openByteStream.bind(transportDriver),
    maxActiveStreams: 32
  })
  const liveSubscriptions = new LiveSubscriptionRegistry({
    manifest,
    operationAuthority,
    connectCompany: transportDriver.connectLive.bind(transportDriver),
    scheduleReconnect: setTimeout,
    cancelReconnect: clearTimeout,
    maxReconnectAttempts: 5,
    reconnectDelaysMs: [100, 250, 500, 1000, 2000],
    maxSubscriptions: 128
  })
  const pluginEventStreams = new PluginEventStreamRegistry({
    manifest,
    operationAuthority,
    pluginAuthority,
    connectEventSource: transportDriver.connectPlugin.bind(transportDriver),
    scheduleReconnect: setTimeout,
    cancelReconnect: clearTimeout,
    defaultRetryMs: 1000,
    maxRetryMs: 30000,
    maxSubscriptions: 64
  })
  const terminalStreams = new TerminalStreamRegistry({
    manifest,
    operationAuthority,
    openTerminal: transportDriver.openTerminal.bind(transportDriver),
    maxActiveStreams: 16
  })
  const router = new PaperclipTransportRouter({
    manifest,
    operationAuthority,
    requestTransport,
    byteStreams,
    liveSubscriptions,
    pluginEventStreams,
    terminalStreams,
    sendPacket: sendPacket,
    maxActiveCorrelations: 128
  })
  return Object.freeze({
    router,
    dispose: (reason) => router.dispose(reason)
  })
}

function createPaperclipLifecycleOwner(manager, runtime, runtimeManifest) {
  const adapter = new PaperclipLifecyclePortAdapter({
    cancelTimeout: clearTimeout,
    commandTimeoutMs: 5000,
    createCommandId: () => crypto.randomUUID(),
    maxCompletedCommandIds: 256,
    maxPendingCommands: 64,
    now: Date.now,
    runtime: runtime,
    scheduleTimeout: setTimeout
  })
  const controller = new PaperclipWorldController({
    manager: manager,
    runtimeManifest: runtimeManifest,
    worldSession: adapter.driver()
  })
  return Object.freeze({ adapter, controller })
}

function registerPaperclipLifecycleShell(win, getController, { ensureStylesheet }) {
  function requireController(event) {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      const error = new Error('Paperclip lifecycle sender is invalid')
      error.code = 'INVALID_LIFECYCLE'
      throw error
    }
    const controller = getController()
    if (controller === null) {
      const error = new Error('Paperclip lifecycle is unavailable')
      error.code = 'PORT_CLOSED'
      throw error
    }
    return controller
  }

  ipcMain.handle('githave-paperclip-shell:mount', async (event, input) => {
    const controller = requireController(event)
    await ensureStylesheet()
    return controller.mount(input)
  })
  ipcMain.handle('githave-paperclip-shell:navigate', (event, input) => {
    const controller = requireController(event)
    return controller.navigate(input)
  })
  ipcMain.handle('githave-paperclip-shell:set-locale', (event, input) => {
    const controller = requireController(event)
    return controller.setLocale(input)
  })
  ipcMain.handle('githave-paperclip-shell:set-theme', (event, input) => {
    const controller = requireController(event)
    return controller.setTheme(input)
  })
  ipcMain.handle('githave-paperclip-shell:dispose', (event, input) => {
    const controller = requireController(event)
    return controller.dispose(input)
  })

  let closed = false
  return Object.freeze(() => {
    if (closed) return
    closed = true
    ipcMain.removeHandler('githave-paperclip-shell:mount')
    ipcMain.removeHandler('githave-paperclip-shell:navigate')
    ipcMain.removeHandler('githave-paperclip-shell:set-locale')
    ipcMain.removeHandler('githave-paperclip-shell:set-theme')
    ipcMain.removeHandler('githave-paperclip-shell:dispose')
  })
}

function registerPaperclipHostResources({ broker, hostAuthority, win }) {
  if (
    !broker ||
    !hostAuthority ||
    typeof hostAuthority.resolveResourceOwner !== 'function' ||
    typeof hostAuthority.resolveGrantOwner !== 'function' ||
    typeof hostAuthority.ackHostIntent !== 'function'
  ) {
    throw new TypeError('Invalid Paperclip Host resource wiring')
  }
  const terminalEventChannel = 'githave-paperclip-resource:terminal-event'
  const closedBrokerMethods = Object.freeze([
    broker.writeTerminal,
    broker.resizeTerminal,
    broker.listFiles,
    broker.readFileChunk,
    broker.getReviewDocument,
    broker.closeSession
  ])

  function requireSender(event) {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      const error = new Error('Paperclip resource sender is invalid')
      error.code = 'HOST_RESOURCE_OWNER_INVALID'
      throw error
    }
  }

  async function requireResourceOwner(event, input) {
    requireSender(event)
    return hostAuthority.resolveResourceOwner({
      resourceSessionId: input.resourceSessionId,
      webContentsId: event.sender.id,
      frameRoutingId: event.senderFrame.routingId
    })
  }

  async function invokeBroker(event, input, method) {
    if (!closedBrokerMethods.includes(broker[method])) {
      const error = new Error('Paperclip resource method is invalid')
      error.code = 'HOST_RESOURCE_INPUT_INVALID'
      throw error
    }
    requireSender(event)
    const contract = paperclipHostResourceMethods[method]
    const request = decodePaperclipHostResourceValue(
      contract.requestSchemaId,
      input,
      contract.maxRequestBytes
    )
    const owner = await requireResourceOwner(event, request)
    if (method === 'writeTerminal') return broker.writeTerminal(request, owner)
    if (method === 'resizeTerminal') return broker.resizeTerminal(request, owner)
    if (method === 'listFiles') return broker.listFiles(request, owner)
    if (method === 'readFileChunk') return broker.readFileChunk(request, owner)
    if (method === 'getReviewDocument') return broker.getReviewDocument(request, owner)
    return broker.closeSession(request, owner)
  }

  ipcMain.handle('githave-paperclip-resource:terminal-write', (event, input) =>
    invokeBroker(event, input, 'writeTerminal')
  )
  ipcMain.handle('githave-paperclip-resource:terminal-resize', (event, input) =>
    invokeBroker(event, input, 'resizeTerminal')
  )
  ipcMain.handle('githave-paperclip-resource:file-list', (event, input) =>
    invokeBroker(event, input, 'listFiles')
  )
  ipcMain.handle('githave-paperclip-resource:file-read-chunk', (event, input) =>
    invokeBroker(event, input, 'readFileChunk')
  )
  ipcMain.handle('githave-paperclip-resource:review-document', (event, input) =>
    invokeBroker(event, input, 'getReviewDocument')
  )
  ipcMain.handle('githave-paperclip-resource:session-close', (event, input) =>
    invokeBroker(event, input, 'closeSession')
  )

  ipcMain.handle('githave-paperclip-shell:launch-grant-redeem', async (event, input) => {
    requireSender(event)
    if (
      input === null ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Reflect.ownKeys(input).length !== 2 ||
      !Object.prototype.hasOwnProperty.call(input, 'launchGrantId') ||
      !Object.prototype.hasOwnProperty.call(input, 'expectedIntent') ||
      typeof input.launchGrantId !== 'string' ||
      !['terminal.pending', 'file.readonly', 'review.open'].includes(input.expectedIntent)
    ) {
      const error = new Error('Paperclip launch grant request is invalid')
      error.code = 'HOST_RESOURCE_INPUT_INVALID'
      throw error
    }
    const owner = await hostAuthority.resolveGrantOwner({
      launchGrantId: input.launchGrantId,
      webContentsId: event.sender.id,
      frameRoutingId: event.senderFrame.routingId
    })
    const result = await broker.redeemGrant(input, owner)
    if (result.resourceKind === 'terminal') {
      await broker.onTerminalEvent(
        { resourceSessionId: result.resourceSessionId },
        owner,
        (terminalEvent) => {
          win.webContents.send('githave-paperclip-resource:terminal-event', terminalEvent)
        }
      )
    }
    return result
  })

  ipcMain.handle('githave-paperclip-shell:host-intent-ack', async (event, input) => {
    requireSender(event)
    return hostAuthority.ackHostIntent(input)
  })

  let closed = false
  return Object.freeze(() => {
    if (closed) return
    closed = true
    void terminalEventChannel
    ipcMain.removeHandler('githave-paperclip-resource:terminal-write')
    ipcMain.removeHandler('githave-paperclip-resource:terminal-resize')
    ipcMain.removeHandler('githave-paperclip-resource:file-list')
    ipcMain.removeHandler('githave-paperclip-resource:file-read-chunk')
    ipcMain.removeHandler('githave-paperclip-resource:review-document')
    ipcMain.removeHandler('githave-paperclip-resource:session-close')
    ipcMain.removeHandler('githave-paperclip-shell:launch-grant-redeem')
    ipcMain.removeHandler('githave-paperclip-shell:host-intent-ack')
  })
}

function attachPaperclipWorldRuntime(win) {
  if (paperclipEmbeddedStylesheet !== null) {
    void paperclipEmbeddedStylesheet.dispose('replace-main-window')
    paperclipEmbeddedStylesheet = null
  }
  if (paperclipLifecycleShellCleanup !== null) {
    paperclipLifecycleShellCleanup()
    paperclipLifecycleShellCleanup = null
  }
  if (paperclipLifecycleOwner !== null) {
    void paperclipLifecycleOwner.adapter.dispose('replace-main-window')
    paperclipLifecycleOwner = null
  }
  if (paperclipHostResourceCleanup !== null) {
    paperclipHostResourceCleanup()
    paperclipHostResourceCleanup = null
  }
  if (paperclipHostBridgeOwner !== null) {
    paperclipHostBridgeOwner.dispose('replace-main-window')
    paperclipHostBridgeOwner = null
  }
  if (paperclipHostResourceBroker !== null) {
    void paperclipHostResourceBroker.dispose()
    paperclipHostResourceBroker = null
  }
  if (paperclipHostResourceProviders !== null) {
    void paperclipHostResourceProviders.dispose()
    paperclipHostResourceProviders = null
  }
  if (paperclipWorldRuntime !== null) {
    void paperclipWorldRuntime.dispose('replace-main-window')
    paperclipWorldRuntime = null
  }
  if (paperclipTransportBackend !== null) {
    void paperclipTransportBackend.dispose('replace-main-window')
    paperclipTransportBackend = null
  }

  const resolved = resolvePaperclipWorldArtifact()
  if (resolved === null) return null
  if (paperclipAssetProtocol === null) {
    const error = new Error('Paperclip asset protocol is unavailable')
    error.code = 'ASSET_PROTOCOL_CLOSED'
    throw error
  }
  if (!resolved.artifact || resolved.artifact.sha256 !== resolved.worldManifest.bundle.sha256) {
    const error = new Error('Paperclip runtime artifact identity is invalid')
    error.code = 'BUNDLE_INTEGRITY_FAILED'
    throw error
  }

  const stylesheetOwner = new PaperclipEmbeddedStylesheet({
    assetProtocol: paperclipAssetProtocol,
    webContents: win.webContents
  })
  paperclipEmbeddedStylesheet = stylesheetOwner
  let runtimeOwner = null
  let lifecycleOwner = null
  const bootstrapManager = resolvePaperclipBootstrapManager(resolved)
  const backend = createPaperclipTransportBackend({
    manager: bootstrapManager,
    manifest: resolved.worldManifest,
    mutationBarrier: resolvePaperclipMutationBarrier(),
    operationAuthority: resolved.operationAuthority,
    pluginAuthority: resolved.pluginAuthority,
    sendPacket(packet) {
      if (runtimeOwner === null) {
        const error = new Error('Paperclip world runtime is unavailable')
        error.code = 'PORT_CLOSED'
        throw error
      }
      return runtimeOwner.send(packet)
    },
    transportDriver: resolved.transportDriver
  })
  const resourceProviders = createPaperclipHostResourceProviders(resolved)
  const resourceBroker = new HostResourceBroker({
    createId: () => crypto.randomUUID(),
    now: Date.now,
    resolveWorkspaceBinding: resolved.hostAuthority.resolveWorkspaceBinding.bind(
      resolved.hostAuthority
    ),
    terminalProvider: resourceProviders.terminalProvider,
    fileProvider: resourceProviders.fileProvider,
    reviewProvider: resourceProviders.reviewProvider
  })
  const hostBridgeOwner = createPaperclipHostBridgeOwner({
    activationCoordinator: paperclipActivationCoordinator,
    hostAuthority: resolved.hostAuthority,
    now: Date.now,
    resourceBroker,
    win
  })
  paperclipActivationCoordinator.setRedemptionObserver((record, input, event) => {
    return resourceBroker.consumeTerminalActivation(
      {
        ...input,
        challengeId: record.activationControlId,
        sessionId: record.grantOrSessionId
      },
      {
        webContentsId: event.sender.id,
        frameRoutingId: event.senderFrame.routingId,
        tabId: record.tabId,
        instanceId: record.instanceId,
        generation: record.generation
      }
    )
  })
  const injector = new PaperclipWorldInjector({ manifest: resolved.worldManifest })
  paperclipWorldRuntime = createPaperclipWorldRuntime({
    artifact: resolved.artifact,
    browserWindow: win,
    createMessageChannel: () => new MessageChannelMain(),
    createSessionId: () => crypto.randomUUID(),
    dispatchPacket(packet, context) {
      if (packet.kind === 'event' && packet.eventType === 'lifecycle.receipt.v1') {
        const adapter = lifecycleOwner?.adapter
        if (!adapter) {
          const error = new Error('Paperclip lifecycle adapter is unavailable')
          error.code = 'PORT_CLOSED'
          throw error
        }
        return adapter.dispatchReceipt({
          eventType: packet.eventType,
          generation: packet.generation,
          instanceId: packet.instanceId,
          payload: packet.payload
        })
      }
      return backend.router.dispatchPacket(packet, context)
    },
    dispatchRequest(packet, context) {
      if (Object.prototype.hasOwnProperty.call(HOST_BRIDGE_METHODS, packet.method)) {
        return hostBridgeOwner.dispatchRequest(packet, context)
      }
      return backend.router.dispatchRequest(packet, context)
    },
    initialInstanceIds: ['githave-paperclip-bootstrap'],
    injector,
    manifest: resolved.worldManifest,
    operationAuthority: resolved.operationAuthority,
    operationAuthorityDescriptor: resolved.operationAuthorityDescriptor
  })
  runtimeOwner = paperclipWorldRuntime
  paperclipHostBridgeOwner = hostBridgeOwner
  paperclipHostResourceBroker = resourceBroker
  paperclipHostResourceProviders = resourceProviders
  const runtimeManifest = Object.freeze({
    protocolVersion: resolved.worldManifest.protocolVersion,
    runtimeManifestDigest: resolved.worldManifest.bundle.runtimeManifestDigest,
    sourceLockDigest: resolved.worldManifest.bundle.sourceLockDigest,
    uiIife: Object.freeze({
      sha256: resolved.worldManifest.bundle.sha256,
      size: resolved.worldManifest.bundle.size
    })
  })
  const disposeLifecycleOwner = (reason) => {
    if (lifecycleOwner === null) return
    const owner = lifecycleOwner
    lifecycleOwner = null
    if (paperclipLifecycleOwner === owner) paperclipLifecycleOwner = null
    void owner.adapter.dispose(reason)
  }
  const replaceLifecycleOwner = (reason) => {
    disposeLifecycleOwner(reason)
    lifecycleOwner = createPaperclipLifecycleOwner(bootstrapManager, runtimeOwner, runtimeManifest)
    paperclipLifecycleOwner = lifecycleOwner
    return lifecycleOwner
  }
  replaceLifecycleOwner('initial-generation')
  const shellCleanup = registerPaperclipLifecycleShell(
    win,
    () => lifecycleOwner?.controller ?? null,
    { ensureStylesheet: () => stylesheetOwner.ensureReady() }
  )
  const resourceCleanup = registerPaperclipHostResources({
    broker: resourceBroker,
    hostAuthority: resolved.hostAuthority,
    win
  })
  paperclipLifecycleShellCleanup = shellCleanup
  paperclipHostResourceCleanup = resourceCleanup
  paperclipTransportBackend = backend
  paperclipWorldRuntime.attach()
  const webContents = win.webContents
  const onReload = (details) => {
    if (details?.isMainFrame !== true || details?.isSameDocument === true) return
    void stylesheetOwner.invalidate('reload')
    for (const owner of resolved.hostAuthority.activeResourceOwners({
      webContentsId: webContents.id
    })) {
      void resourceBroker.destroyOwner(owner)
    }
    hostBridgeOwner.revokeAll('reload')
    replaceLifecycleOwner('reload')
  }
  webContents.on('did-start-navigation', onReload)
  webContents.once('destroyed', () => {
    webContents.removeListener('did-start-navigation', onReload)
    void stylesheetOwner.dispose('web-contents-destroyed')
    if (paperclipEmbeddedStylesheet === stylesheetOwner) paperclipEmbeddedStylesheet = null
    disposeLifecycleOwner('web-contents-destroyed')
    hostBridgeOwner.dispose('web-contents-destroyed')
    if (paperclipHostBridgeOwner === hostBridgeOwner) paperclipHostBridgeOwner = null
    resourceCleanup()
    if (paperclipHostResourceCleanup === resourceCleanup) {
      paperclipHostResourceCleanup = null
    }
    paperclipActivationCoordinator.setRedemptionObserver(null)
    void resourceBroker.dispose()
    if (paperclipHostResourceBroker === resourceBroker) paperclipHostResourceBroker = null
    void resourceProviders.dispose()
    if (paperclipHostResourceProviders === resourceProviders) {
      paperclipHostResourceProviders = null
    }
    shellCleanup()
    if (paperclipLifecycleShellCleanup === shellCleanup) {
      paperclipLifecycleShellCleanup = null
    }
    void backend.dispose('web-contents-destroyed')
    if (paperclipTransportBackend === backend) paperclipTransportBackend = null
  })
  win.once('closed', () => {
    void stylesheetOwner.dispose('window-closed')
    if (paperclipEmbeddedStylesheet === stylesheetOwner) paperclipEmbeddedStylesheet = null
    disposeLifecycleOwner('window-closed')
    hostBridgeOwner.dispose('window-closed')
    if (paperclipHostBridgeOwner === hostBridgeOwner) paperclipHostBridgeOwner = null
    resourceCleanup()
    if (paperclipHostResourceCleanup === resourceCleanup) {
      paperclipHostResourceCleanup = null
    }
    paperclipActivationCoordinator.setRedemptionObserver(null)
    void resourceBroker.dispose()
    if (paperclipHostResourceBroker === resourceBroker) paperclipHostResourceBroker = null
    void resourceProviders.dispose()
    if (paperclipHostResourceProviders === resourceProviders) {
      paperclipHostResourceProviders = null
    }
    shellCleanup()
    if (paperclipLifecycleShellCleanup === shellCleanup) {
      paperclipLifecycleShellCleanup = null
    }
    if (paperclipWorldRuntime === runtimeOwner) paperclipWorldRuntime = null
    if (paperclipTransportBackend === backend) {
      void backend.dispose('window-closed')
      paperclipTransportBackend = null
    }
  })
  return runtimeOwner
}

function createWindowPolicyContext() {
  const development = process.env.NODE_ENV === 'development' || process.env.ELECTRON_IS_DEV === '1'
  const configuredDevServer = process.env.ELECTRON_RENDERER_URL
  return Object.freeze({
    appDocumentUrl: pathToFileURL(path.join(__dirname, '../renderer/index.html')).href,
    devServerUrl:
      typeof configuredDevServer === 'string' && configuredDevServer.length > 0
        ? configuredDevServer
        : 'http://127.0.0.1/',
    mode: development ? 'development' : 'production',
    platform: process.platform
  })
}

function configureWindowNavigation(win, policyContext) {
  win.webContents.on('will-navigate', (event, candidateUrl) => {
    const decision = classifyNavigation({ ...policyContext, candidateUrl })
    if (decision.action === 'allow') return
    event.preventDefault()
    if (decision.action === 'open-external') {
      void Promise.resolve(shell.openExternal(decision.url)).catch(() => undefined)
    }
  })
  win.webContents.setWindowOpenHandler(({ url: candidateUrl }) => {
    const decision = classifyWindowOpen({ ...policyContext, candidateUrl })
    if (decision.action === 'open-external') {
      void Promise.resolve(shell.openExternal(decision.url)).catch(() => undefined)
    }
    return { action: 'deny' }
  })
}

const applyWorkspaceWindowNavigationPolicy = configureWindowNavigation

function registerWorkspaceTabWindow(
  win,
  { bootstrapTransferId = null, isPrimary = false, sessionId = crypto.randomUUID() } = {}
) {
  if (!win || win.isDestroyed() || !Number.isSafeInteger(win.webContents?.id)) return null
  const existing = workspaceTabWindows.get(win.webContents.id)
  if (existing?.win === win) return existing.metadata
  const metadata = {
    bootstrapTransferId,
    isPrimary,
    sessionId
  }
  const webContentsId = win.webContents.id
  workspaceTabWindows.set(webContentsId, { metadata, win })
  win.once('closed', () => {
    workspaceTabTransferBroker.disposeWebContents(webContentsId)
    workspaceTabWindows.delete(webContentsId)
  })
  return metadata
}

function getTrustedWorkspaceWindow(event) {
  const sender = event?.sender
  if (!sender || !Number.isSafeInteger(sender.id)) return null
  if (!isTrustedMainFrameEvent(event, sender)) return null
  const entry = workspaceTabWindows.get(sender.id)
  if (
    !entry ||
    entry.win.isDestroyed() ||
    entry.win.webContents?.id !== sender.id
  ) {
    return null
  }
  return entry
}

function resolveWorkspaceWindowBounds(point) {
  const fallback = screen.getPrimaryDisplay().workArea
  const display = Number.isFinite(point?.x) && Number.isFinite(point?.y)
    ? screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) })
    : null
  const workArea = display?.workArea || fallback
  const width = Math.min(1320, Math.max(900, workArea.width - 96))
  const height = Math.min(920, Math.max(680, workArea.height - 96))
  const desiredX = Number.isFinite(point?.x) ? Math.round(point.x - 120) : workArea.x + 48
  const desiredY = Number.isFinite(point?.y) ? Math.round(point.y - 20) : workArea.y + 48
  return {
    width,
    height,
    x: Math.min(Math.max(desiredX, workArea.x), workArea.x + workArea.width - width),
    y: Math.min(Math.max(desiredY, workArea.y), workArea.y + workArea.height - height)
  }
}

async function createWorkspaceTabWindow({ descriptor, point, transferId }) {
  const policyContext = createWindowPolicyContext()
  const location = buildInternalWorkspaceLocation({ ...policyContext, route: descriptor.route })
  const bounds = resolveWorkspaceWindowBounds(point)
  const isWin = process.platform === 'win32'
  const win = new BrowserWindow({
    ...bounds,
    frame: isWin,
    titleBarStyle: isWin ? 'default' : 'hidden',
    autoHideMenuBar: isWin,
    show: false,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  applyWorkspaceWindowNavigationPolicy(win, policyContext)
  const sessionId = crypto.randomUUID()
  registerWorkspaceTabWindow(win, {
    bootstrapTransferId: transferId,
    isPrimary: false,
    sessionId
  })
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show()
      win.focus()
    }
  })
  try {
    await win.loadURL(location.url)
  } catch (error) {
    if (!win.isDestroyed()) win.destroy()
    throw error
  }
  return { sessionId, win }
}

function hideWindowToTray(win) {
  if (!win || win.isDestroyed()) {
    return
  }

  if (process.platform === 'darwin') {
    macTrayHideInProgress = true
    macTrayHidden = true
  }

  win.hide()
}

async function showMainWindowFromTray() {
  const win = await ensureMainWindow()
  if (!win) {
    console.error('无法创建或访问主窗口')
    return
  }

  if (!win.isVisible()) {
    win.show()
  }
  win.focus()
  scheduleTrayMenuUpdate()
}

// 检查并确保主窗口存在
async function ensureMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow
  }

  if (mainWindowCreationPromise) {
    console.log('主窗口正在初始化，等待现有创建流程完成')
    return mainWindowCreationPromise
  }

  console.log('主窗口不存在或已销毁，重新创建')

  mainWindowCreationPromise = (async () => {
    try {
      const newWin = await createWindow()
      mainWindow = newWin
      console.log('主窗口已重新创建')
      return newWin
    } catch (err) {
      console.error('重新创建主窗口失败:', err)
      return null
    } finally {
      mainWindowCreationPromise = null
    }
  })()

  return mainWindowCreationPromise
}

// 更新托盘菜单状态
function updateTrayMenu() {
  if (!tray) return

  const windowIsVisible = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible())

  const menuItems = [
    {
      label: '打开主界面',
      click: async () => {
        await showMainWindowFromTray()
      }
    },
    { type: 'separator' },
    {
      label: windowIsVisible ? '隐藏到托盘' : '显示主窗口',
      click: async () => {
        if (mainWindowCreationPromise) {
          console.log('主窗口正在初始化，忽略托盘菜单触发')
          return
        }

        const win = await ensureMainWindow()
        if (win) {
          if (win.isVisible()) {
            console.log('托盘菜单：隐藏到托盘')
            hideWindowToTray(win)
            console.log('主窗口已隐藏到托盘')
          } else {
            console.log('托盘菜单：显示主窗口')
            win.show()
            win.focus()
            console.log('主窗口已显示并聚焦')
          }
          // 更新菜单状态
          scheduleTrayMenuUpdate()
        } else {
          console.error('无法创建或访问主窗口')
        }
      }
    },
    { type: 'separator' },
    {
      label: '完全退出',
      click: () => {
        console.log('托盘菜单：完全退出程序')
        void showExitConfirmation().catch(logExitFailure)
      }
    }
  ]

  trayContextMenu = Menu.buildFromTemplate(menuItems)
  // 在 Windows 上，显式调用 setContextMenu 可以确保右键菜单正常工作
  tray.setContextMenu(trayContextMenu)
}

function scheduleTrayMenuUpdate(delay = 100) {
  if (!tray) return

  if (trayMenuUpdateTimer) {
    clearTimeout(trayMenuUpdateTimer)
  }

  trayMenuUpdateTimer = setTimeout(() => {
    trayMenuUpdateTimer = null
    updateTrayMenu()
  }, delay)
}

// 不再使用全局快捷键，改为在窗口中使用本地快捷键
function registerQuitShortcut() {
  // 确保取消所有全局快捷键注册，彻底避免污染其他应用
  if (quitShortcutRegistered) {
    try {
      globalShortcut.unregisterAll() // 取消所有全局快捷键
      quitShortcutRegistered = false
      console.log('已取消所有全局快捷键注册')
    } catch (error) {
      console.error('取消全局快捷键注册失败:', error)
    }
  }

  // 不再注册全局快捷键，改为使用应用菜单中的本地快捷键
}

function registerMainWindow(win) {
  if (!win || win.isDestroyed()) {
    return null
  }

  if (mainWindow !== null && mainWindow !== win) void disposePaperclipNativeView()
  mainWindow = win
  registerWorkspaceTabWindow(win, { isPrimary: true, sessionId: 'main' })
  attachPaperclipWorldRuntime(win)

  registerQuitShortcut()

  if (!win.__githaveMainWindowAttached) {
    win.__githaveMainWindowAttached = true
    win.webContents.on('did-finish-load', dispatchDeepLinks)

    if (process.platform === 'win32' || process.platform === 'darwin') {
      win.on('close', (event) => {
        console.log('窗口关闭事件触发')

        if (isInstallingUpdate || isPerformingExit) {
          console.log('更新安装或完全退出进行中，允许主窗口关闭')
          return
        }

        event.preventDefault()
        hideWindowToTray(win)
        console.log('窗口已隐藏到系统托盘，程序继续在后台运行')
        scheduleTrayMenuUpdate()
      })

      win.on('closed', () => {
        console.log('窗口已销毁，清理相关资源')

        void disposePaperclipNativeView()
        cleanupServiceLogListeners()
        console.log('已清理服务日志监听器，剩余数量:', serviceLogListeners.size)
        mainWindow = null
      })

      if (process.platform === 'win32') {
        win.on('minimize', () => {
          console.log('窗口最小化事件触发')
          hideWindowToTray(win)
          console.log('窗口最小化时隐藏到托盘')
          scheduleTrayMenuUpdate()
        })
      }

      if (process.platform === 'darwin') {
        win.on('hide', () => {
          if (macTrayHideInProgress) {
            console.log('macOS: 窗口隐藏（托盘操作），隐藏Dock图标')
            app.dock.hide()
          } else {
            console.log('macOS: 窗口隐藏（系统行为），保持Dock图标可见')
            app.dock.show()
            macTrayHidden = false
          }
          macTrayHideInProgress = false
          scheduleTrayMenuUpdate()
        })

        win.on('show', () => {
          console.log('macOS: 窗口显示，显示Dock图标')
          macTrayHideInProgress = false
          macTrayHidden = false
          app.dock.show()
          scheduleTrayMenuUpdate()
        })
      }
    } else {
      win.on('closed', () => {
        console.log('窗口已销毁，清理相关资源')
        cleanupServiceLogListeners()
        console.log('已清理服务日志监听器，剩余数量:', serviceLogListeners.size)
        mainWindow = null
      })
    }

    if (process.platform !== 'darwin') {
      win.on('hide', () => {
        console.log('窗口隐藏事件触发，刷新托盘菜单状态')
        scheduleTrayMenuUpdate()
      })

      win.on('show', () => {
        console.log('窗口显示事件触发，刷新托盘菜单状态')
        scheduleTrayMenuUpdate()
      })
    }
  }

  scheduleTrayMenuUpdate(0)
  return win
}

// 显示退出确认对话框
async function showExitConfirmation() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    // 如果主窗口不存在，直接退出
    await performExit()
    return
  }

  // 如果主窗口可见，显示确认对话框
  if (mainWindow.isVisible()) {
    const { dialog } = require('electron')
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['取消', '完全退出'],
      defaultId: 0,
      cancelId: 0,
      title: '确认退出',
      message: '确定要完全退出 GitHave 吗？',
      detail: '退出后将停止所有后台服务。'
    })

    if (result.response === 1) {
      await performExit()
    }
  } else {
    // 如果主窗口隐藏，直接退出
    await performExit()
  }
}

function logExitFailure(error) {
  console.error('完全退出失败:', error)
}

async function cleanupBeforeExit() {
  await stopAgentToolchainMainServiceForExit()
  if (paperclipEmbeddedStylesheet !== null) {
    await paperclipEmbeddedStylesheet.dispose('app-exit')
    paperclipEmbeddedStylesheet = null
  }
  await detachPaperclipUiProtocol('app-exit')
  detachPaperclipAssetProtocol('app-exit')
  await disposePaperclipNativeView()
  if (paperclipTransportBackend !== null) {
    await paperclipTransportBackend.dispose('app-exit')
    paperclipTransportBackend = null
  }
  await stopPaperclipManagerForExit()
  try {
    // 清理全局快捷键
    console.log('清理全局快捷键...')
    globalShortcut.unregisterAll()
    quitShortcutRegistered = false

    // 清理所有子进程
    console.log('清理子进程...')
    for (const child of childProcesses) {
      if (child && !child.killed) {
        try {
          child.kill('SIGTERM')
          console.log(`已终止子进程: ${child.pid}`)
        } catch (err) {
          console.error('终止子进程失败:', err)
        }
      }
    }
    childProcesses.length = 0

    // 清理终端实例
    console.log('清理终端实例...')
    if (typeof terminals !== 'undefined' && terminals) {
      terminals.forEach((terminal, terminalId) => {
        try {
          terminal.kill()
          terminals.delete(terminalId)
        } catch (e) {
          console.error('清理终端实例时出错:', e)
        }
      })
    }

    // 清理日志文件
    console.log('清理日志文件...')
    await cleanupAllLogFiles()

    // 清理服务日志监听器
    console.log('清理服务日志监听器...')
    cleanupServiceLogListeners()

    console.log('程序退出流程完成')
  } catch (err) {
    console.error('退出流程中发生错误:', err)
  }
}

// 执行程序退出
async function performExit() {
  if (isPerformingExit) return
  console.log('开始执行程序退出流程')
  isPerformingExit = true
  try {
    await paperclipUpgradeMainWiring.prepareExit('ordinary-exit')
    app.exit(0)
  } catch (error) {
    isPerformingExit = false
    console.error('完全退出被未确认的清理状态阻止:', error)
    throw error
  }
}

// 调试函数：检查图标路径
function debugIconPaths() {
  console.log('=== 图标路径调试信息 ===')
  console.log('process.platform:', process.platform)
  console.log('process.resourcesPath:', process.resourcesPath)
  console.log('__dirname:', __dirname)
  console.log('NODE_ENV:', process.env.NODE_ENV)
  console.log('ELECTRON_IS_DEV:', process.env.ELECTRON_IS_DEV)

  const isDevelopment =
    process.env.NODE_ENV === 'development' || process.env.ELECTRON_IS_DEV === '1'
  console.log('isDevelopment:', isDevelopment)

  const testPaths = [
    path.join(__dirname, '../../resources/icon_tray.png'),
    path.join(__dirname, '../../resources/icon_tray_32.png'),
    path.join(__dirname, '../../resources/icon.png'),
    path.join(process.resourcesPath, 'resources/icon_tray.png'),
    path.join(process.resourcesPath, 'resources/icon_tray_32.png'),
    path.join(process.resourcesPath, 'resources/icon.png')
  ]

  console.log('\n=== 检查图标文件 ===')
  testPaths.forEach((testPath, index) => {
    const exists = fs.existsSync(testPath)
    console.log(`${index + 1}. ${exists ? '✅' : '❌'} ${testPath}`)
  })
}

// 创建系统托盘
function createTray() {
  // 调试图标路径
  debugIconPaths()

  // 托盘图标路径 - 根据系统选择合适的图标尺寸
  let iconPath
  let isDevelopment = process.env.NODE_ENV === 'development' || process.env.ELECTRON_IS_DEV === '1'

  if (process.platform === 'win32') {
    // Windows系统使用32x32像素图标
    if (isDevelopment) {
      iconPath = path.join(__dirname, '../../resources/icon_tray.png')
    } else {
      iconPath = path.join(process.resourcesPath, 'resources/icon_tray.png')
    }
  } else {
    // macOS系统使用16x16像素图标
    if (isDevelopment) {
      iconPath = path.join(__dirname, '../../resources/icon_tray.png')
    } else {
      iconPath = path.join(process.resourcesPath, 'resources/icon_tray.png')
    }
  }

  // 检查图标文件是否存在，如果不存在则尝试其他路径
  if (!fs.existsSync(iconPath)) {
    console.warn(`托盘图标文件不存在: ${iconPath}`)

    // 尝试备选路径
    const fallbackPaths = [
      // 开发环境备选
      path.join(__dirname, '../../resources/icon.png'),
      // 生产环境备选
      path.join(process.resourcesPath, 'resources/icon.png'),
      // 通用备选
      path.join(__dirname, '../../resources/icon.png')
    ]

    for (const fallbackPath of fallbackPaths) {
      if (fs.existsSync(fallbackPath)) {
        iconPath = fallbackPath
        console.log(`使用备选图标: ${iconPath}`)
        break
      }
    }
  }

  try {
    // 创建托盘
    tray = new Tray(iconPath)
    console.log(`成功创建系统托盘，使用图标: ${iconPath}`)
  } catch (error) {
    console.error('创建系统托盘失败:', error)
    // 如果创建托盘失败，尝试使用默认图标
    const defaultIconPaths = [
      path.join(process.resourcesPath, 'resources/icon.png'),
      path.join(__dirname, '../../resources/icon.png'),
      path.join(__dirname, '../../resources/icon.png')
    ]

    for (const defaultIconPath of defaultIconPaths) {
      try {
        if (fs.existsSync(defaultIconPath)) {
          tray = new Tray(defaultIconPath)
          console.log(`使用默认图标创建系统托盘: ${defaultIconPath}`)
          break
        }
      } catch (defaultError) {
        console.warn(`尝试使用默认图标失败: ${defaultIconPath}`, defaultError.message)
        continue
      }
    }

    if (!tray) {
      console.error('所有图标路径都失败，无法创建系统托盘')
      return // 如果都失败了，就不创建托盘
    }
  }

  // 设置托盘提示
  tray.setToolTip('GitHave - AI驱动的代码仓库助手')

  // 设置初始右键菜单
  updateTrayMenu()

  tray.on('click', async () => {
    if (mainWindowCreationPromise) {
      console.log('主窗口正在初始化，忽略托盘单击')
      return
    }
    console.log('托盘单击事件：打开主界面')
    await showMainWindowFromTray()
  })

  tray.on('right-click', () => {
    console.log('托盘右键事件：显示菜单')
    // 在 Windows 上，使用了 setContextMenu 后，系统会自动处理右键菜单弹出
    // 只有在非 Windows 平台，或者有特殊需求时才手动弹出
    if (process.platform !== 'win32' && trayContextMenu) {
      tray.popUpContextMenu(trayContextMenu)
    }
  })

  tray.on('double-click', async () => {
    if (mainWindowCreationPromise) {
      console.log('主窗口正在初始化，忽略托盘双击')
      return
    }
    console.log('托盘双击事件：打开主界面')
    await showMainWindowFromTray()
  })
}

// 检测系统代理设置
async function detectSystemProxy() {
  try {
    console.log('[Proxy] 开始检测系统代理设置...')

    // 1. 检测环境变量中的代理设置
    const envProxy = {
      http: process.env.HTTP_PROXY || process.env.http_proxy,
      https: process.env.HTTPS_PROXY || process.env.https_proxy,
      noProxy: process.env.NO_PROXY || process.env.no_proxy
    }

    if (envProxy.http || envProxy.https) {
      console.log('[Proxy] 检测到环境变量代理设置:')
      console.log('[Proxy] HTTP_PROXY:', envProxy.http)
      console.log('[Proxy] HTTPS_PROXY:', envProxy.https)
      console.log('[Proxy] NO_PROXY:', envProxy.noProxy)

      proxyConfig.http = envProxy.http
      proxyConfig.https = envProxy.https
      proxyConfig.detected = true
      return proxyConfig
    }

    // 2. 检测VPN连接
    const vpnDetected = await detectVPNConnection()
    if (vpnDetected) {
      console.log('[Proxy] 检测到VPN连接，尝试自动适配代理设置...')
    }

    // 3. 检测系统代理设置（Windows/macOS）
    if (process.platform === 'win32') {
      await detectWindowsProxy()
    } else if (process.platform === 'darwin') {
      await detectMacOSProxy()
    } else if (process.platform === 'linux') {
      await detectLinuxProxy()
    }

    // 4. 如果系统代理检测失败，尝试检测常见VPN代理工具
    if (!proxyConfig.detected) {
      await detectCommonVPNProxies()
    }

    if (proxyConfig.detected) {
      console.log('[Proxy] 系统代理检测完成:')
      console.log('[Proxy] HTTP代理:', proxyConfig.http)
      console.log('[Proxy] HTTPS代理:', proxyConfig.https)
    } else {
      console.log('[Proxy] 未检测到系统代理设置')
    }

    return proxyConfig
  } catch (error) {
    console.error('[Proxy] 代理检测失败:', error)
    return proxyConfig
  }
}

// 检测Windows系统代理
async function detectWindowsProxy() {
  try {
    const { exec } = require('child_process')
    const { promisify } = require('util')
    const execAsync = promisify(exec)

    // 使用PowerShell检测代理设置
    const command = `
      Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" |
      Select-Object ProxyEnable, ProxyServer |
      ConvertTo-Json
    `

    const { stdout } = await execAsync(`powershell -Command "${command}"`)
    const proxyInfo = JSON.parse(stdout)

    if (proxyInfo.ProxyEnable === 1 && proxyInfo.ProxyServer) {
      const proxyUrl = `http://${proxyInfo.ProxyServer}`
      proxyConfig.http = proxyUrl
      proxyConfig.https = proxyUrl
      proxyConfig.detected = true
      console.log('[Proxy] Windows代理检测成功:', proxyUrl)
    }
  } catch (error) {
    console.warn('[Proxy] Windows代理检测失败:', error.message)
  }
}

// 检测macOS系统代理
async function detectMacOSProxy() {
  try {
    const { exec } = require('child_process')
    const { promisify } = require('util')
    const execAsync = promisify(exec)

    // 检测HTTP代理 - 使用更可靠的方法
    const httpCommand =
      'scutil --proxy | grep "HTTPProxy" | head -1 | sed "s/.*HTTPProxy : \\(.*\\)/\\1/"'
    const httpsCommand =
      'scutil --proxy | grep "HTTPSProxy" | head -1 | sed "s/.*HTTPSProxy : \\(.*\\)/\\1/"'
    const portCommand =
      'scutil --proxy | grep "HTTPPort" | head -1 | sed "s/.*HTTPPort : \\(.*\\)/\\1/"'

    const [httpHost, httpsHost, port] = await Promise.all([
      execAsync(httpCommand).catch(() => ({ stdout: '' })),
      execAsync(httpsCommand).catch(() => ({ stdout: '' })),
      execAsync(portCommand).catch(() => ({ stdout: '' }))
    ])

    const httpHostStr = httpHost.stdout.trim()
    const httpsHostStr = httpsHost.stdout.trim()
    const portStr = port.stdout.trim()

    console.log('[Proxy] macOS代理检测原始输出:', { httpHostStr, httpsHostStr, portStr })

    if (httpHostStr && portStr) {
      // 直接使用解析后的值
      const proxyUrl = `http://${httpHostStr}:${portStr}`
      proxyConfig.http = proxyUrl
      proxyConfig.https = httpsHostStr ? `http://${httpsHostStr}:${portStr}` : proxyUrl
      proxyConfig.detected = true
      console.log('[Proxy] macOS代理检测成功:', proxyUrl)
    }
  } catch (error) {
    console.warn('[Proxy] macOS代理检测失败:', error.message)
  }
}

// 检测VPN连接
async function detectVPNConnection() {
  try {
    if (process.platform === 'darwin') {
      // macOS: 检测VPN接口
      const { exec } = require('child_process')
      const { promisify } = require('util')
      const execAsync = promisify(exec)

      const result = await execAsync('ifconfig | grep -E "(utun|ppp|tun|tap)" | head -1')
      if (result.stdout.trim()) {
        console.log('[Proxy] 检测到VPN接口:', result.stdout.trim())
        return true
      }
    } else if (process.platform === 'win32') {
      // Windows: 检测VPN适配器
      const { exec } = require('child_process')
      const { promisify } = require('util')
      const execAsync = promisify(exec)

      const result = await execAsync('netsh interface show interface | findstr /i "vpn"')
      if (result.stdout.trim()) {
        console.log('[Proxy] 检测到VPN适配器:', result.stdout.trim())
        return true
      }
    } else if (process.platform === 'linux') {
      // Linux: 检测VPN接口
      const { exec } = require('child_process')
      const { promisify } = require('util')
      const execAsync = promisify(exec)

      const result = await execAsync('ip link show | grep -E "(tun|tap|ppp)" | head -1')
      if (result.stdout.trim()) {
        console.log('[Proxy] 检测到VPN接口:', result.stdout.trim())
        return true
      }
    }

    return false
  } catch (error) {
    console.warn('[Proxy] VPN检测失败:', error.message)
    return false
  }
}

// 检测常见VPN代理工具
async function detectCommonVPNProxies() {
  try {
    console.log('[Proxy] 开始检测常见VPN代理工具...')

    // 常见VPN代理工具的默认端口
    const commonProxyPorts = [
      { name: 'Clash', ports: [7890, 7891] },
      { name: 'V2Ray', ports: [1080, 10809] },
      { name: 'Shadowsocks', ports: [1080, 1081] },
      { name: 'Surge', ports: [6152, 6153] },
      { name: 'Quantumult X', ports: [9090, 9091] },
      { name: 'Proxifier', ports: [8080, 3128] },
      { name: 'Charles', ports: [8888, 8889] },
      { name: 'Fiddler', ports: [8888, 8889] }
    ]

    const localhost = '127.0.0.1'

    for (const tool of commonProxyPorts) {
      for (const port of tool.ports) {
        const proxyUrl = `http://${localhost}:${port}`
        const isWorking = await testProxyPort(proxyUrl)

        if (isWorking) {
          console.log(`[Proxy] 检测到${tool.name}代理: ${proxyUrl}`)
          proxyConfig.http = proxyUrl
          proxyConfig.https = proxyUrl
          proxyConfig.detected = true
          return true
        }
      }
    }

    console.log('[Proxy] 未检测到常见VPN代理工具')
    return false
  } catch (error) {
    console.warn('[Proxy] 常见VPN代理工具检测失败:', error.message)
    return false
  }
}

// 测试代理端口是否可用
async function testProxyPort(proxyUrl) {
  try {
    const https = require('https')
    const { URL } = require('url')
    const { HttpsProxyAgent } = require('https-proxy-agent')

    const testUrl = 'https://api.github.com'
    const url = new URL(testUrl)

    return new Promise((resolve) => {
      const options = {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: 'GET',
        timeout: 3000, // 3秒超时
        headers: {
          'User-Agent': 'GitHave/1.0'
        }
      }

      // 使用代理
      try {
        const agent = new HttpsProxyAgent(proxyUrl)
        options.agent = agent
      } catch {
        resolve(false)
        return
      }

      const req = https.request(options, (res) => {
        // 200-499都表示连接成功
        if (res.statusCode >= 200 && res.statusCode < 500) {
          resolve(true)
        } else {
          resolve(false)
        }
      })

      req.on('error', () => {
        resolve(false)
      })

      req.on('timeout', () => {
        req.destroy()
        resolve(false)
      })

      req.setTimeout(3000)
      req.end()
    })
  } catch {
    return false
  }
}

// 检测Linux系统代理
async function detectLinuxProxy() {
  try {
    // 检测常见的Linux代理环境变量
    const proxyVars = [
      'HTTP_PROXY',
      'http_proxy',
      'HTTPS_PROXY',
      'https_proxy',
      'ALL_PROXY',
      'all_proxy'
    ]

    for (const varName of proxyVars) {
      const value = process.env[varName]
      if (value) {
        proxyConfig.http = value
        proxyConfig.https = value
        proxyConfig.detected = true
        console.log('[Proxy] Linux代理检测成功:', value)
        break
      }
    }
  } catch (error) {
    console.warn('[Proxy] Linux代理检测失败:', error.message)
  }
}

// 配置Git代理
async function configureGitProxy() {
  if (!proxyConfig.detected) {
    console.log('[Proxy] 未检测到代理，跳过Git代理配置')
    return
  }

  try {
    console.log('[Proxy] 开始配置Git代理...')

    const gitPath = await getGitPath()
    if (!gitPath) {
      console.warn('[Proxy] Git未安装，跳过代理配置')
      return
    }

    // 配置Git HTTP代理
    if (proxyConfig.http) {
      await runCommand(`${gitPath} config --global http.proxy ${proxyConfig.http}`)
      console.log('[Proxy] Git HTTP代理已配置:', proxyConfig.http)
    }

    // 配置Git HTTPS代理
    if (proxyConfig.https) {
      await runCommand(`${gitPath} config --global https.proxy ${proxyConfig.https}`)
      console.log('[Proxy] Git HTTPS代理已配置:', proxyConfig.https)
    }

    // 配置Git不代理的域名（本地地址等）
    const noProxyDomains = ['localhost', '127.0.0.1', '*.local', '*.localdomain']

    for (const domain of noProxyDomains) {
      try {
        await runCommand(`${gitPath} config --global --add http.proxyException ${domain}`)
      } catch {
        // 忽略重复添加的错误
      }
    }

    console.log('[Proxy] Git代理配置完成')
  } catch (error) {
    console.error('[Proxy] Git代理配置失败:', error)
  }
}

// 配置Node.js环境代理
function configureNodeProxy() {
  if (!proxyConfig.detected) {
    console.log('[Proxy] 未检测到代理，跳过Node.js代理配置')
    return
  }

  try {
    console.log('[Proxy] 开始配置Node.js环境代理...')

    // 设置环境变量
    if (proxyConfig.http) {
      process.env.HTTP_PROXY = proxyConfig.http
      process.env.http_proxy = proxyConfig.http
    }

    if (proxyConfig.https) {
      process.env.HTTPS_PROXY = proxyConfig.https
      process.env.https_proxy = proxyConfig.https
    }

    // 配置Node.js的全局代理
    const https = require('https')
    const http = require('http')

    try {
      if (proxyConfig.https) {
        const { HttpsProxyAgent } = require('https-proxy-agent')
        const httpsAgent = new HttpsProxyAgent(proxyConfig.https)
        https.globalAgent = httpsAgent
        console.log('[Proxy] HTTPS代理Agent配置成功')
      }

      if (proxyConfig.http) {
        const { HttpProxyAgent } = require('http-proxy-agent')
        const httpAgent = new HttpProxyAgent(proxyConfig.http)
        http.globalAgent = httpAgent
        console.log('[Proxy] HTTP代理Agent配置成功')
      }
    } catch (agentError) {
      console.warn('[Proxy] 代理Agent配置失败，使用环境变量:', agentError.message)
      // 即使Agent配置失败，环境变量仍然有效
    }

    console.log('[Proxy] Node.js环境代理配置完成')
  } catch (error) {
    console.error('[Proxy] Node.js代理配置失败:', error)
  }
}

// 测试GitHub连接
async function testGitHubConnection() {
  try {
    console.log('[Proxy] 开始全面测试GitHub连接...')

    // 测试多个GitHub服务端点
    const testEndpoints = [
      { name: 'GitHub API', url: 'https://api.github.com', timeout: 5000 },
      { name: 'GitHub Web', url: 'https://github.com', timeout: 5000 },
      { name: 'GitHub SSH', url: 'https://github.com:443', timeout: 5000 },
      { name: 'GitHub Raw', url: 'https://raw.githubusercontent.com', timeout: 5000 },
      { name: 'GitHub Gist', url: 'https://gist.githubusercontent.com', timeout: 5000 }
    ]

    const results = []
    let successCount = 0

    for (const endpoint of testEndpoints) {
      try {
        const result = await testSingleEndpoint(endpoint)
        results.push(result)
        if (result.success) {
          successCount++
        }
      } catch (error) {
        results.push({
          name: endpoint.name,
          success: false,
          message: `连接失败: ${error.message}`
        })
      }
    }

    // 计算总体成功率
    const successRate = (successCount / testEndpoints.length) * 100
    const isOverallSuccess = successRate >= 60 // 60%以上成功即认为连接正常

    console.log(
      `[Proxy] GitHub连接测试完成: ${successCount}/${testEndpoints.length} 成功 (${successRate.toFixed(1)}%)`
    )

    return {
      success: isOverallSuccess,
      message: isOverallSuccess
        ? `GitHub连接正常 (${successCount}/${testEndpoints.length} 服务可用)`
        : `GitHub连接异常 (仅${successCount}/${testEndpoints.length} 服务可用)`,
      details: results,
      successRate: successRate
    }
  } catch (error) {
    console.error('[Proxy] GitHub连接测试失败:', error.message)
    return {
      success: false,
      message: `GitHub连接失败: ${error.message}`,
      details: [],
      successRate: 0
    }
  }
}

// 测试单个端点
async function testSingleEndpoint(endpoint) {
  return new Promise((resolve) => {
    const https = require('https')
    const { URL } = require('url')

    const url = new URL(endpoint.url)

    const options = {
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method: 'GET',
      timeout: endpoint.timeout,
      headers: {
        'User-Agent': 'GitHave/1.0'
      }
    }

    const req = https.request(options, (res) => {
      // 200-499都表示连接成功
      if (res.statusCode >= 200 && res.statusCode < 500) {
        resolve({
          name: endpoint.name,
          success: true,
          message: `连接正常 (状态码: ${res.statusCode})`,
          statusCode: res.statusCode
        })
      } else {
        resolve({
          name: endpoint.name,
          success: false,
          message: `连接异常 (状态码: ${res.statusCode})`,
          statusCode: res.statusCode
        })
      }
    })

    req.on('error', (error) => {
      resolve({
        name: endpoint.name,
        success: false,
        message: `连接失败: ${error.message}`,
        statusCode: null
      })
    })

    req.on('timeout', () => {
      req.destroy()
      resolve({
        name: endpoint.name,
        success: false,
        message: '连接超时',
        statusCode: null
      })
    })

    req.setTimeout(endpoint.timeout)
    req.end()
  })
}

console.log('UserData 路径是：', app.getPath('userData'))

// 协议注册 - 让浏览器能通过 githave:// 协议拉起应用
const PROTOCOL = 'githave'
const portalImports = createPortalImports({
  lookup: (id) => createProductionRepositoryLookup(createGitHaveRepositoryRequest()).getById(id),
  tmpdir: os.tmpdir(),
  backups: () => path.join(app.getPath('userData'), 'index-backups'),
  readBranch: (cwd) => new Promise((resolve, reject) => {
    execFile('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
      cwd, timeout: 5000, windowsHide: true
    }, (err, stdout) => {
      if (err) reject(new Error('无法确认本地分支，请在仓库中检出索引所对应的分支'))
      else resolve(stdout.trim())
    })
  })
})
const pendingDeepLinks = [] // 可能在 app ready 前到来的 URL

// ---- 单实例：Windows/Linux 深链通过 argv 进入这里
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    // Windows: argv 里包含 githave://...
    const deepLink = argv.find((a) => typeof a === 'string' && a.startsWith(`${PROTOCOL}://`))
    if (deepLink) queueDeepLink(deepLink)
    focusMainWindow()
  })
}

function focusMainWindow() {
  const win =
    mainWindow && !mainWindow.isDestroyed() ? mainWindow : BrowserWindow.getAllWindows()[0]
  if (win) {
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) win.show()
    if (process.platform === 'win32') win.setSkipTaskbar(false)
    win.focus()
    scheduleTrayMenuUpdate()
  }
}

// ---- macOS: 从系统事件接收 URL
app.on('open-url', (event, url) => {
  event.preventDefault()
  queueDeepLink(url)
})

// ---- 开发态/生产态：协议注册
function registerProtocol() {
  // 生产安装版：简单注册
  if (!process.defaultApp) {
    app.setAsDefaultProtocolClient(PROTOCOL)
    return
  }
  // 开发态：传入可执行路径和入口脚本路径
  // 修复：只传入主入口文件，避免参数过长导致socket消息错误
  const exe = process.execPath
  const entry = path.resolve(__dirname, '../main/index.js')
  console.log('[registerProtocol] 开发环境协议注册:', { exe, entry })
  app.setAsDefaultProtocolClient(PROTOCOL, exe, [entry])
}

// ---- 解析 & 排队
function queueDeepLink(raw) {
  if (!raw) {
    console.log('[queueDeepLink] 深链接为空，跳过')
    return
  }
  if (pendingDeepLinks.length >= 16) pendingDeepLinks.shift()
  pendingDeepLinks.push(raw)
  console.log('[queueDeepLink] 深链接已入队，当前队列长度:', pendingDeepLinks.length)
  dispatchDeepLinks() // 若窗口已就绪会立即派发
}

function parseDeepLink(raw) {
  try {
    // 兼容 githave://open?... 与 githave:///open?...
    // new URL 在 hostname 为空时，可从 pathname 拿路由
    const u = new URL(raw)
    if (u.protocol !== 'githave:') return null
    const host = (u.hostname || '').trim() // 可能为空
    let route = host
    if (!route) {
      // pathname 可能是 "/open" 或 "/open/xxx"
      route = (u.pathname || '').replace(/^\/+/, '').split('/')[0]
    }

    // 通用参数
    const repo = u.searchParams.get('repo') || ''
    const tab = u.searchParams.get('tab') || ''
    const token = u.searchParams.get('token') || ''
    const user_id = u.searchParams.get('user_id') || ''
    const username = u.searchParams.get('username') || ''
    const email = u.searchParams.get('email') || ''
    const timestamp = u.searchParams.get('timestamp') || ''
    const verified = u.searchParams.get('verified') || ''

    // 导入索引操作参数
    const github = u.searchParams.get('github') || ''
    const download = u.searchParams.get('download') || ''
    const filename = u.searchParams.get('filename') || ''

    // 克隆仓库操作参数
    const owner = u.searchParams.get('owner') || ''
    const branch = u.searchParams.get('branch') || ''
    const description = u.searchParams.get('description') || ''
    const isPrivate = u.searchParams.get('private') === 'true'
    if (route === 'import' || route === 'clone') {
      return portalRequest({ route, owner, repo, github, download, filename, branch, description, isPrivate })
    }

    return {
      route,
      repo,
      tab,
      token,
      user_id,
      username,
      email,
      timestamp,
      verified,
      github,
      download,
      filename,
      owner,
      branch,
      description,
      isPrivate,
      raw
    }
  } catch {
    return null
  }
}

function dispatchDeepLinks() {
  if (!pendingDeepLinks.length || !mainWindow || mainWindow.isDestroyed()) return
  const contents = mainWindow.webContents
  if (contents.isDestroyed() || contents.isLoadingMainFrame()) return
  const candidateUrl = contents.getURL()
  if (!candidateUrl || classifyNavigation({ ...createWindowPolicyContext(), candidateUrl }).action !== 'allow') return
  while (pendingDeepLinks.length) {
    const payload = parseDeepLink(pendingDeepLinks[0]) || { route: 'invalid-transfer' }
    if (payload.route === 'import') payload.ticket = portalImports.issue(payload, contents.id)
    contents.send('protocol-url', payload)
    pendingDeepLinks.shift()
  }
  focusMainWindow()
}

// 服务日志监听状态
let serviceLogEnabled = true
let serviceLogListeners = new Set()
let serviceLogTimer = null // 存储日志监听的计时器ID

// parseLogLevel / normalizeServiceTag 已下沉到 ./utils/logLevel，
// 测试见 tests/unit/logLevel.test.mjs（覆盖中英文 / Go 风格 / 边界）

// 清理已销毁的服务日志监听器
function cleanupServiceLogListeners() {
  const validListeners = new Set()
  serviceLogListeners.forEach((sender) => {
    if (sender && !sender.isDestroyed()) {
      validListeners.add(sender)
    }
  })
  const removedCount = serviceLogListeners.size - validListeners.size
  if (removedCount > 0) {
    console.log(`清理了 ${removedCount} 个已销毁的服务日志监听器`)
  }
  serviceLogListeners = validListeners
}

let winstonLogEnabled = true
let winstonLogListeners = new Set()
// let winstonLogTimer = null // 保留用于未来功能扩展

// 子进程日志监听相关变量
let childProcessLogEnabled = false
let childProcessLogListeners = new Set()

/**
 * 日志系统
 * TODO 看看为什么不tail打印了
 */
// 日志文件路径
const logFilePath = path.join(app.getPath('userData'), 'logs', 'logs.log')

// 清理所有winston日志文件的函数
async function cleanupAllLogFiles() {
  try {
    // 先刷新剩余的日志队列
    flushLogQueue()
    // 关闭winston logger的所有transports
    winstonLogger.close()
    // 等待一小段时间确保文件句柄释放
    await new Promise((resolve) => setTimeout(resolve, 100))

    // 获取日志文件所在目录
    const logDir = path.dirname(logFilePath)
    const logBaseName = path.basename(logFilePath, '.log')

    // 读取目录中的所有文件
    if (fs.existsSync(logDir)) {
      const files = fs.readdirSync(logDir)

      // 过滤出所有相关的日志文件（logs.log, logs1.log, logs2.log等）
      const logFiles = files.filter((file) => {
        return file === `${logBaseName}.log` || file.match(new RegExp(`^${logBaseName}\\d+\\.log$`))
      })

      // 删除所有找到的日志文件
      for (const logFile of logFiles) {
        const fullPath = path.join(logDir, logFile)
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath)
          console.log(`日志文件已清理: ${logFile}`)
        }
      }

      if (logFiles.length === 0) {
        console.log('未找到需要清理的日志文件')
      }
    }
  } catch (err) {
    console.error('清理日志文件时出错:', err)
  }
}
// 创建 winston 文件日志记录器。
// console 已在下方保留原始输出；这里若再挂 Console transport，会让每条日志在终端重复一次。
const winstonLogger = winston.createLogger({
  level: 'info',
  format: format.printf((info) => `${info.message}`), // 只输出消息内容，不添加时间戳和日志级别
  transports: [
    // 文件日志（可根据需要配置文件大小、轮转等）
    new transports.File({
      filename: logFilePath,
      options: { flags: 'a' },
      maxsize: 10 * 1024 * 1024, // 例如：10MB 达到后会新生成日志文件
      format: format.printf((info) => `${info.message}`) // 文件日志不添加换行符
    })
  ]
})
// 定义一个日志队列，用于批量写入（限流）日志
const logQueue = []
let isFlushing = false

// 定时刷新日志队列：将积累的日志一次性写入 winstonLogger
function flushLogQueue() {
  if (isFlushing) return
  isFlushing = true
  while (logQueue.length) {
    const { level, message } = logQueue.shift()
    // 这里只负责异步落盘。前端订阅已在 logMessage 入队时即时发送，不能在此重复广播。
    winstonLogger.log(level, message)
  }
  isFlushing = false
}

// 每隔7秒刷新一次日志队列（根据业务情况可调整间隔时间）
setInterval(flushLogQueue, 7000)

// 封装日志记录方法，将日志追加到队列中
function logMessage(level, ...args) {
  // 将传入参数拼接成一行日志字符串
  const message = args.join(' ')
  logQueue.push({ level, message })

  // 即时发送winston日志到前端，不等待队列刷新
  if (winstonLogEnabled && winstonLogListeners.size > 0) {
    const fallback =
      level === 'error'
        ? 'error'
        : level === 'success'
          ? 'info'
          : level === 'warn'
            ? 'warn'
            : level === 'debug'
              ? 'debug'
              : 'info'
    const logData = {
      serviceName: 'electron',
      type: parseLogLevel(message, fallback),
      message: message.trim(),
      timestamp: new Date().toISOString()
    }

    // 使用Array.from创建一个副本进行迭代，避免在迭代过程中修改集合
    Array.from(winstonLogListeners).forEach((sender) => {
      try {
        // 检查sender是否已被销毁
        if (sender.isDestroyed()) {
          // 如果已被销毁，从集合中移除
          winstonLogListeners.delete(sender)
          console.log('已移除已销毁的winston日志监听器')
        } else {
          sender.send('winston-log', logData)
        }
      } catch (err) {
        console.error('发送winston日志失败:', err)
        // 出错时也从集合中移除该sender
        winstonLogListeners.delete(sender)
      }
    })
  }
}
// 根据环境对 console.log / console.error 进行改造，开发时同时写入控制台和队列
const isProduction = process.env.NODE_ENV === 'production'
const isDevelopment = !isProduction
if (isProduction) {
  // // 生产环境关闭 console 输出（不建议在生产环境下大量输出）
  // console.log = () => {}
  // console.error = () => {}
  const originalLog = console.log
  const originalError = console.error
  console.log = (...args) => {
    originalLog(...args)
    logMessage('info', ...args)
  }
  console.error = (...args) => {
    originalError(...args)
    logMessage('error', ...args)
  }
} else {
  const originalLog = console.log
  const originalError = console.error
  console.log = (...args) => {
    originalLog(...args)
    logMessage('info', ...args)
  }
  console.error = (...args) => {
    originalError(...args)
    logMessage('error', ...args)
  }
}

// 启动标记。不要在真实启动路径中保留“模拟错误”，否则每次启动都会制造一条假故障。
console.log('应用启动，使用 winston 日志记录器')

// GPU 和缓存优化命令行参数
// app.disableHardwareAcceleration()
// app.commandLine.appendSwitch('ignore-gpu-blocklist')
// app.commandLine.appendSwitch('enable-gpu-rasterization')
// app.commandLine.appendSwitch('enable-zero-copy')
// app.commandLine.appendSwitch('enable-accelerated-2d-canvas')
// app.commandLine.appendSwitch('disk-cache-size', (100 * 1024 * 1024).toString()) // 100MB 缓存

// ── 让渲染层对 loopback 直连，绕过系统代理 ─────────────────────────────
// macOS 系统代理常被 Clash/Surge/V2Ray 等占用（HTTPEnable=1 指向 127.0.0.1:7890）。
// Electron 渲染层（Chromium）默认读系统代理但不读 `no_proxy` 环境变量，
// 会把对 127.0.0.1:19151 / :5566 / :5533 这些本地 Go 服务的请求也发去代理 →
// 代理拒绝 → 渲染层报 ERR_CONNECTION_REFUSED。
// `<-loopback>` 是 Chromium 内置 token，覆盖 127.0.0.1 / ::1 / localhost 全部直连。
// 必须在 app ready 前调用才生效。
app.commandLine.appendSwitch('proxy-bypass-list', '<-loopback>')

const childProcesses = []
// const STATIC_SERVER_PORT = 19166 // 保留用于未来功能扩展

// 保留启动静态服务器函数（仅开发环境可能使用）
// async function startStaticServer() {
//   const staticRoot = path.resolve(__dirname, '../renderer')
//   if (!existsSync(staticRoot)) {
//     throw new Error(`静态目录不存在: ${staticRoot}`)
//   }
//   const httpServer = require('http-server')
//   const server = httpServer.createServer({ root: staticRoot })
//   return new Promise((resolveServer, reject) => {
//     server.listen(STATIC_SERVER_PORT, '127.0.0.1', (err) => {
//       if (err) {
//         reject(err)
//       } else {
//         console.log(`[static-server] started at http://127.0.0.1:${STATIC_SERVER_PORT}`)
//         resolveServer()
//       }
//     })
//   })
// }

// 注册 scheme，保证安全性
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { secure: true, standard: true } },
  {
    scheme: PAPERCLIP_ASSET_SCHEME,
    privileges: { corsEnabled: true, secure: true, standard: true, supportFetchAPI: true }
  },
  {
    scheme: PAPERCLIP_UI_SCHEME,
    privileges: {
      allowServiceWorkers: true,
      corsEnabled: true,
      secure: true,
      standard: true,
      stream: true,
      supportFetchAPI: true
    }
  }
])

// 根据是否打包，修改资源路径
// function getResourcePath(fileName) {
//   if (app.isPackaged) {
//     console.log('app.getAppPath()', app.getAppPath())
//     return path.join(process.resourcesPath, 'app.asar.unpacked', 'bin', fileName)
//   }
//   console.log('app.getAppPath()', app.getAppPath())
//   return path.join(app.getAppPath(), 'bin', fileName)
// }

function getUserResourcePath(fileName) {
  if (app.isPackaged) {
    const p = path.join(app.getPath('userData'), fileName)
    return p
  }
  const p = path.join(app.getAppPath(), 'bin', fileName)
  return p
}

function getExecutablePath(name) {
  const ext = process.platform === 'win32' ? '.exe' : ''
  return getUserResourcePath(name + ext)
}

// 辅助函数：执行命令并返回 stdout（错误交由调用者处理）
async function runCommand(cmd, env = process.env) {
  const { stdout } = await execAsync(cmd, { env })
  return stdout.trim()
}

// spawnAndTrack：统一使用 pipe 模式捕获输出，避免阻塞，在子进程退出时清理事件监听器，防止内存泄漏
function spawnAndTrack(command, args, options = {}) {
  const spawnOptions = {
    windowsHide: process.platform === 'win32',
    ...options,
    stdio: 'pipe'
  }
  const proc = spawn(command, args, spawnOptions)

  // 发送服务日志到前端的辅助函数
  const sendServiceLogToFrontend = (type, message, serviceName) => {
    if (serviceLogEnabled && serviceLogListeners.size > 0) {
      // 先清理已销毁的监听器
      cleanupServiceLogListeners()

      if (serviceLogListeners.size === 0) {
        return // 如果没有有效的监听器，直接返回
      }

      const logData = {
        serviceName: serviceName,
        type: type, // 'info', 'error', 'success'
        message: message.trim(),
        timestamp: new Date().toISOString()
      }

      // 向所有有效的监听窗口发送日志
      serviceLogListeners.forEach((sender) => {
        try {
          sender.send('service-log', logData)
        } catch (err) {
          console.error('发送服务日志失败:', err)
        }
      })
    }
  }

  // 把解析出的日志等级映射到 winston 支持的 4 个等级（debug/info/warn/error）
  const toWinstonLevel = (lv) => (lv === 'debug' || lv === 'warn' || lv === 'error' ? lv : 'info')

  // 定义独立的事件处理函数，方便后面移除监听器
  // 关键改动：stdout / stderr 都按内容解析真实等级。
  // 之所以 stderr 默认仍然取 'info' 而不是 'error'：Go 生态（zap/logrus/标准 log）
  // 默认把 INFO 也写到 stderr，简单按 stream 分级会把 99% 的启动日志都标成 ERROR。
  const onStdoutData = (chunk) => {
    const dataStr = chunk.toString()
    const trimmed = dataStr.trim()
    if (!trimmed) return
    const level = parseLogLevel(trimmed, 'info')
    winstonLogger.log(toWinstonLevel(level), trimmed)
    if (proc.tag) {
      sendServiceLogToFrontend(level, trimmed, normalizeServiceTag(proc.tag))
    }
  }

  const onStderrData = (chunk) => {
    const dataStr = chunk.toString()
    const trimmed = dataStr.trim()
    if (!trimmed) return
    const level = parseLogLevel(trimmed, 'info')
    winstonLogger.log(toWinstonLevel(level), trimmed)
    if (proc.tag) {
      sendServiceLogToFrontend(level, trimmed, normalizeServiceTag(proc.tag))
    }
  }

  if (proc.stdout) {
    proc.stdout.on('data', onStdoutData)
  }
  if (proc.stderr) {
    proc.stderr.on('data', onStderrData)
  }

  // 将子进程保存到全局 childProcesses 数组中
  childProcesses.push(proc)

  // 如果子进程日志监听已启用，为新进程添加日志监听器
  if (childProcessLogEnabled && childProcessLogListeners.size > 0) {
    // 添加stdout监听器
    if (proc.stdout) {
      const onChildStdoutData = (chunk) => {
        const dataStr = chunk.toString()
        const trimmed = dataStr.trim()
        if (!trimmed) return
        const logData = {
          serviceName: normalizeServiceTag(proc.tag),
          type: parseLogLevel(trimmed, 'info'),
          message: trimmed,
          timestamp: new Date().toISOString()
        }

        // 使用Array.from创建一个副本进行迭代，避免在迭代过程中修改集合
        Array.from(childProcessLogListeners).forEach((sender) => {
          try {
            // 检查sender是否已被销毁
            if (sender.isDestroyed()) {
              // 如果已被销毁，从集合中移除
              childProcessLogListeners.delete(sender)
              console.log('已移除已销毁的子进程日志监听器')
            } else {
              sender.send('child-process-log', logData)
            }
          } catch (err) {
            console.error('发送子进程日志失败:', err)
            // 出错时也从集合中移除该sender，避免持续刷屏
            childProcessLogListeners.delete(sender)
            console.log('已移除失效的子进程日志监听器')
          }
        })
      }

      proc.stdout.on('data', onChildStdoutData)
      proc._stdoutHandler = onChildStdoutData
    }

    // 添加stderr监听器（stderr 默认按 info 解析，由 parseLogLevel 升格为 warn/error）
    if (proc.stderr) {
      const onChildStderrData = (chunk) => {
        const dataStr = chunk.toString()
        const trimmed = dataStr.trim()
        if (!trimmed) return
        const logData = {
          serviceName: normalizeServiceTag(proc.tag),
          type: parseLogLevel(trimmed, 'info'),
          message: trimmed,
          timestamp: new Date().toISOString()
        }

        // 使用Array.from创建一个副本进行迭代，避免在迭代过程中修改集合
        Array.from(childProcessLogListeners).forEach((sender) => {
          try {
            // 检查sender是否已被销毁
            if (sender.isDestroyed()) {
              // 如果已被销毁，从集合中移除
              childProcessLogListeners.delete(sender)
              console.log('已移除已销毁的子进程日志监听器')
            } else {
              sender.send('child-process-log', logData)
            }
          } catch (err) {
            console.error('发送子进程日志失败:', err)
            // 出错时也从集合中移除该sender，避免持续刷屏
            childProcessLogListeners.delete(sender)
            console.log('已移除失效的子进程日志监听器')
          }
        })
      }

      proc.stderr.on('data', onChildStderrData)
      proc._stderrHandler = onChildStderrData
    }

    proc._logListenersAttached = true
  }

  // 监听子进程的退出事件
  proc.on('close', (code, signal) => {
    console.log(
      `[spawnAndTrack] 子进程 ${command} 开始退出，退出码: ${code}，信号: ${signal}，tag: ${proc.tag}`
    )

    // 清理 stdout 和 stderr 上的事件监听器
    if (proc.stdout) {
      proc.stdout.removeListener('data', onStdoutData)
      if (proc._stdoutHandler) {
        proc.stdout.removeListener('data', proc._stdoutHandler)
        delete proc._stdoutHandler
      }
      proc.stdout.removeAllListeners('data')
    }
    if (proc.stderr) {
      proc.stderr.removeListener('data', onStderrData)
      if (proc._stderrHandler) {
        proc.stderr.removeListener('data', proc._stderrHandler)
        delete proc._stderrHandler
      }
      proc.stderr.removeAllListeners('data')
    }

    // 从全局数组中移除该进程引用
    const index = childProcesses.indexOf(proc)
    if (index !== -1) {
      childProcesses.splice(index, 1)
      console.log(
        `[spawnAndTrack] 已从childProcesses中移除进程 ${command}，剩余进程数: ${childProcesses.length}`
      )
    } else {
      console.log(`[spawnAndTrack] 进程 ${command} 不在childProcesses数组中`)
    }

    console.log(`[spawnAndTrack] 子进程 ${command} 退出处理完成`)
  })

  return proc
}

/* IPC 事件及处理 */

// 安装状态跟踪
const installationStatus = {
  python: { installed: false, installing: false, progress: 0, name: 'Python' },
  git: { installed: false, installing: false, progress: 0, name: 'Git' },
  pandoc: { installed: false, installing: false, progress: 0, name: 'Pandoc' }
}

// 检查命令是否可用（如果是Windows，则直接执行对应指令来判断）
async function checkCommand(command) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      // 绝对路径（含盘符或 .exe 或者反斜杠），直接校验是否存在
      const looksLikePath =
        /:\\/.test(command) || command.toLowerCase().endsWith('.exe') || command.includes('\\')
      if (looksLikePath) {
        try {
          // 如果文件存在就直接返回该路径；否则尝试 --version 验证
          if (existsSync(command)) {
            return resolve(command)
          }
          exec(`"${command}" --version`, (error) => {
            return resolve(!error || !error.code ? command : null)
          })
        } catch {
          return resolve(null)
        }
        return
      }

      switch (command) {
        case 'python':
        case 'python3':
          exec(`python --version`, (error, stdout) => {
            console.log(`python --version: ${stdout}`)
            resolve(!error || !error.code ? stdout.trim() : null)
          })
          return // 防止继续执行Unix命令
        case 'git':
          exec(`git --version`, (error, stdout) => {
            console.log(`git --version: ${stdout}`)
            resolve(!error || !error.code ? stdout.trim() : null)
          })
          return // 防止继续执行Unix命令
        case 'pandoc':
          exec(`pandoc --version`, (error, stdout) => {
            console.log(`pandoc --version: ${stdout}`)
            resolve(!error || !error.code ? stdout.trim() : null)
          })
          return // 防止继续执行Unix命令
        case 'ollama':
          // 优先用 where 定位绝对路径；失败则回退到 --version 判断 PATH 可执行
          exec(`where ollama`, (err, stdout) => {
            if (!err && stdout && stdout.trim()) {
              const first = stdout.split(/\r?\n/).find(Boolean)
              resolve(first ? first.trim() : 'ollama')
            } else {
              exec(`ollama --version`, (error2) => {
                resolve(!error2 || !error2.code ? 'ollama' : null)
              })
            }
          })
          return // 防止继续执行Unix命令
      }
    }
    // 只在非Windows系统上执行
    exec(`command -v ${command}`, (error, stdout) => {
      console.log(`command -v ${command}: ${stdout}`)
      resolve(!error || !error.code ? stdout.trim() : null)
    })
  })
}

// 获取系统架构
async function getSystemArchitecture() {
  try {
    // 先获取当前进程架构
    const { stdout: processArch } = await execAsync('/usr/bin/uname -m')
    console.log(`当前进程架构: ${processArch.trim()}`)

    // 检查是否支持 arm64 执行
    try {
      // 尝试使用 arch -arm64 运行一个简单命令
      await execAsync('/usr/bin/arch -arm64 echo "Testing arm64 support"')
      console.log('系统支持 arm64 执行')

      // 如果能够运行 arm64 命令，则说明系统上有 arm64 支持
      // 这通常表示这是一台 Apple Silicon Mac
      if (processArch.trim() === 'x86_64') {
        console.log('检测到在 Apple Silicon 上使用 Rosetta 2 运行')
      }

      // 即使当前在 Rosetta 下运行，也返回 arm64，以使用适当的 Homebrew 路径
      return 'arm64'
    } catch {
      // 如果不能运行 arm64 命令，说明这是一台 Intel Mac
      console.log('系统不支持 arm64 执行，可能是 Intel Mac')
      return 'x86_64'
    }
  } catch (error) {
    console.error('获取系统架构失败:', error)
    // 当无法确定时，根据 process.arch 来决定
    return process.arch.includes('arm') ? 'arm64' : 'x86_64'
  }
}

let globalBrewPath = null

// 配置 Homebrew 国内镜像源
async function configureBrewMirror() {
  if (!globalBrewPath) {
    console.log('未找到 Homebrew 路径，跳过镜像配置')
    return
  }

  try {
    // const mirrorCommands = [
    //   'export HOMEBREW_BOTTLE_DOMAIN=https://mirrors.aliyun.com/homebrew/homebrew-bottles',
    //   'export HOMEBREW_API_DOMAIN=https://mirrors.aliyun.com/homebrew/homebrew-bottles/api',
    //   'export HOMEBREW_BREW_GIT_REMOTE=https://mirrors.aliyun.com/homebrew/brew.git',
    //   'export HOMEBREW_CORE_GIT_REMOTE=https://mirrors.aliyun.com/homebrew/homebrew-core.git'
    // ]

    // 设置环境变量到当前进程
    process.env.HOMEBREW_BOTTLE_DOMAIN = 'https://mirrors.aliyun.com/homebrew/homebrew-bottles'
    process.env.HOMEBREW_API_DOMAIN = 'https://mirrors.aliyun.com/homebrew/homebrew-bottles/api'
    process.env.HOMEBREW_BREW_GIT_REMOTE = 'https://mirrors.aliyun.com/homebrew/brew.git'
    process.env.HOMEBREW_CORE_GIT_REMOTE = 'https://mirrors.aliyun.com/homebrew/homebrew-core.git'

    console.log('已配置 Homebrew 国内镜像源 (阿里云)')
    console.log('HOMEBREW_BOTTLE_DOMAIN:', process.env.HOMEBREW_BOTTLE_DOMAIN)
    console.log('HOMEBREW_API_DOMAIN:', process.env.HOMEBREW_API_DOMAIN)

    // 可选：更新 tap 源
    // try {
    //   await execAsync(
    //     `${globalBrewPath} tap --custom-remote homebrew/core https://mirrors.aliyun.com/homebrew/homebrew-core.git`
    //   )
    //   console.log('已更新 homebrew/core tap 源为国内镜像')
    // } catch (tapError) {
    //   console.log('更新 tap 源失败，但不影响正常使用:', tapError.message)
    // }
  } catch (error) {
    console.error('配置 Homebrew 镜像源失败:', error.message)
  }
}

async function initBrewPath() {
  const arch = await getSystemArchitecture()
  // 检查默认路径
  const defaultBrewPath = arch === 'arm64' ? '/opt/homebrew/bin/brew' : '/usr/local/bin/brew'
  if (fs.existsSync(defaultBrewPath)) {
    console.log(`找到 Homebrew 的默认路径: ${defaultBrewPath}, 架构: ${arch}`)
    globalBrewPath = defaultBrewPath
    await configureBrewMirror()
    updateBrew()
    return
  }

  // 如果默认路径不存在，尝试使用 command -v 来找
  const brewPath = await checkCommand('brew')
  if (brewPath) {
    console.log(`找到 Homebrew 的路径: ${brewPath}, 架构: ${arch}`)
    globalBrewPath = brewPath
    await configureBrewMirror()
    updateBrew()
    return
  }

  // 检查另一个可能的路径 (架构不同的路径)
  const alternativePath = arch === 'arm64' ? '/usr/local/bin/brew' : '/opt/homebrew/bin/brew'
  if (fs.existsSync(alternativePath)) {
    console.log(`找到 Homebrew 的替代路径: ${alternativePath}, 架构: ${arch}`)
    globalBrewPath = alternativePath
    await configureBrewMirror()
    updateBrew()
    return
  }
  // 找不到 Homebrew
  console.log(`未找到 Homebrew, 架构: ${arch}`)
  return null
}

async function updateBrew() {
  if (process.platform !== 'darwin') return
  console.log('当前平台为 macOS')
  const brewPath = await getBrewPath()
  if (!brewPath) return

  // 30s 超时兜底：brew update 走网络且可能与系统已有 brew 进程互斥
  // ("Another brew update is running")，不应阻塞启动流程。
  // execAsync 的 timeout 选项会向子进程发 SIGTERM，外层 Promise.race 再加一道保险。
  const BREW_UPDATE_TIMEOUT_MS = 30 * 1000
  const updateP = execAsync(`${globalBrewPath} update`, {
    timeout: BREW_UPDATE_TIMEOUT_MS,
    killSignal: 'SIGTERM'
  })
  const timeoutP = new Promise((resolve) =>
    setTimeout(() => resolve({ __timedOut: true }), BREW_UPDATE_TIMEOUT_MS + 2000)
  )

  Promise.race([updateP, timeoutP])
    .then((result) => {
      if (result && result.__timedOut) {
        console.warn(`Homebrew 更新超过 ${BREW_UPDATE_TIMEOUT_MS}ms，跳过（不影响启动）`)
        return
      }
      console.log('Homebrew 版本更新信息:', result.stdout)
    })
    .catch((err) => {
      // 包括 timeout 触发的 SIGTERM、"another brew update running" 等，全部吞掉
      console.warn('Homebrew 更新失败（已跳过，不影响启动）:', err.message || err)
    })
}

// 根据架构获取 Homebrew 路径
async function getBrewPath() {
  return globalBrewPath
}

// 检查 Homebrew 是否安装
async function checkBrewInstalled() {
  try {
    const brewPath = await getBrewPath()

    // 如果找到了 Homebrew 路径，获取版本信息
    if (brewPath) {
      const { stdout } = await execAsync(`${brewPath} --version`)
      const version = stdout.trim()
      const arch = await getSystemArchitecture()

      return {
        installed: true,
        version: version,
        path: brewPath,
        architecture: arch
      }
    }

    // 找不到 Homebrew
    return {
      installed: false,
      version: null,
      path: null
    }
  } catch (error) {
    console.error('检查 Homebrew 安装状态失败:', error)
    return {
      installed: false,
      error: error.message
    }
  }
}

// 检查所有依赖的状态
async function checkDependenciesStatus() {
  const results = {}
  for (const [pkg, status] of Object.entries(installationStatus)) {
    const isInstalled = await checkCommand(pkg === 'python' ? 'python3' : pkg)
    status.installed = isInstalled !== null
    status.progress = isInstalled ? 100 : 0
    results[pkg] = { ...status }
  }
  return results
}

// 安装单个包
async function installPackage(pkgName, event = null) {
  // 发送日志到前端的辅助函数
  const sendLogToFrontend = (type, message) => {
    if (event) {
      event.sender.send('install-log', {
        packageName: pkgName,
        type: type, // 'info', 'error', 'success'
        message: message,
        timestamp: new Date().toISOString()
      })
    }
    // 同时输出到控制台
    if (type === 'error') {
      console.error(message)
    } else {
      console.log(message)
    }
  }

  if (process.platform !== 'win32') {
    const brewPath = await getBrewPath()

    if (!brewPath) {
      const errorMsg = 'Homebrew 未安装，无法继续安装包'
      sendLogToFrontend('error', errorMsg)
      return { success: false, message: errorMsg }
    }

    if (installationStatus[pkgName]?.installing) {
      const errorMsg = `${pkgName} is already being installed`
      sendLogToFrontend('error', errorMsg)
      return { success: false, message: errorMsg }
    }

    installationStatus[pkgName].installing = true
    installationStatus[pkgName].progress = 10
    installationStatus[pkgName].installed = false

    // 获取当前架构信息
    const processArch = await execAsync('/usr/bin/uname -m').then(({ stdout }) => stdout.trim())
    const isAppleSilicon = brewPath.includes('/opt/homebrew')
    const runningUnderRosetta = isAppleSilicon && processArch === 'x86_64'

    const archInfo = `安装 ${pkgName}: 进程架构=${processArch}, 是否在 Rosetta 下运行=${runningUnderRosetta}`
    sendLogToFrontend('info', archInfo)

    return new Promise((resolve) => {
      let brewInstall
      const packageToInstall = pkgName === 'python' ? 'python@3.11' : pkgName

      // 如果在 Apple Silicon 上使用 Rosetta 2 运行，需要使用 arch -arm64 来强制以 ARM 模式运行 brew
      if (runningUnderRosetta) {
        const cmdInfo = `使用 arch -arm64 强制以 ARM 模式运行: ${brewPath} install ${packageToInstall}`
        sendLogToFrontend('info', cmdInfo)
        brewInstall = spawn('/usr/bin/arch', ['-arm64', brewPath, 'install', packageToInstall])
      } else {
        const cmdInfo = `正常运行: ${brewPath} install ${packageToInstall}`
        sendLogToFrontend('info', cmdInfo)
        brewInstall = spawn(brewPath, ['install', packageToInstall])
      }

      brewInstall.stdout.on('data', (data) => {
        const output = data.toString().trim()
        if (output) {
          sendLogToFrontend('info', `[${pkgName}] ${output}`)
        }
        installationStatus[pkgName].progress = Math.min(
          installationStatus[pkgName].progress + 30,
          90
        )
      })

      brewInstall.stderr.on('data', (data) => {
        const output = data.toString().trim()
        if (output) {
          sendLogToFrontend('error', `[${pkgName} 错误] ${output}`)
        }
      })

      brewInstall.on('close', (code) => {
        const success = code === 0
        installationStatus[pkgName].installing = false
        installationStatus[pkgName].installed = success
        installationStatus[pkgName].progress = success ? 100 : 0

        if (success) {
          const successMsg = `${pkgName} 安装成功完成`
          sendLogToFrontend('success', successMsg)
        } else {
          const errorMsg = `${pkgName} 安装失败，退出码: ${code}`
          sendLogToFrontend('error', errorMsg)
        }

        resolve({ success, code, logs: [] })
      })
    })
  } else {
    // Windows 安装部分
    if (installationStatus[pkgName]?.installing) {
      const errorMsg = `${pkgName} is already being installed`
      sendLogToFrontend('error', errorMsg)
      return { success: false, message: errorMsg }
    }

    installationStatus[pkgName].installing = true
    installationStatus[pkgName].progress = 10
    installationStatus[pkgName].installed = false

    const startMsg = `开始在 Windows 上安装 ${pkgName}`
    sendLogToFrontend('info', startMsg)

    return new Promise((resolve) => {
      let installCommand, installArgs

      switch (pkgName) {
        case 'python':
        case 'python3': {
          // Windows系统下直接打开微软商店Python页面
          const pythonStoreUrl = 'ms-windows-store://pdp/?productid=9NRWMJP3717K' // Python 3.11官方版本
          sendLogToFrontend('info', '正在打开微软商店Python页面，请手动安装Python...')

          shell
            .openExternal(pythonStoreUrl)
            .then(() => {
              sendLogToFrontend('success', '已打开微软商店Python页面，请按照页面提示完成安装')

              // 由于是手动安装，我们不能确定安装状态，建议用户安装完成后重新检测
              installationStatus[pkgName].installing = false
              installationStatus[pkgName].progress = 50 // 设置为50%表示已引导用户

              resolve({
                success: true,
                code: 0,
                message: '已打开微软商店，请手动完成Python安装后重新检测环境',
                logs: []
              })
            })
            .catch((error) => {
              const errorMsg = `打开微软商店失败: ${error.message}`
              sendLogToFrontend('error', errorMsg)
              installationStatus[pkgName].installing = false
              resolve({ success: false, message: errorMsg })
            })
          return // 提前返回，避免继续执行后面的代码
        }
        case 'git': {
          installCommand = 'winget'
          installArgs = [
            'install',
            '--id',
            'Git.Git',
            '-e',
            '--accept-source-agreements',
            '--accept-package-agreements'
          ]
          break
        }
        case 'pandoc': {
          installCommand = 'winget'
          installArgs = [
            'install',
            '--source',
            'winget',
            '--exact',
            '--id',
            'JohnMacFarlane.Pandoc',
            '--accept-source-agreements',
            '--accept-package-agreements'
          ]
          break
        }
        default: {
          installationStatus[pkgName].installing = false
          const errorMsg = `Unknown package: ${pkgName}`
          sendLogToFrontend('error', errorMsg)
          return resolve({ success: false, message: errorMsg })
        }
      }

      const cmdInfo = `执行命令: ${installCommand} ${installArgs.join(' ')}`
      sendLogToFrontend('info', cmdInfo)

      const installProcess = spawn(installCommand, installArgs, { shell: true })

      installProcess.stdout.on('data', (data) => {
        const output = data.toString().trim()
        if (output) {
          sendLogToFrontend('info', `[${pkgName}] ${output}`)
        }
        installationStatus[pkgName].progress = Math.min(
          installationStatus[pkgName].progress + 30,
          90
        )
      })

      installProcess.stderr.on('data', (data) => {
        const output = data.toString().trim()
        if (output) {
          sendLogToFrontend('error', `[${pkgName} 错误] ${output}`)
        }
      })

      installProcess.on('close', (code) => {
        const success = code === 0
        installationStatus[pkgName].installing = false
        installationStatus[pkgName].installed = success
        installationStatus[pkgName].progress = success ? 100 : 0

        if (success) {
          const successMsg = `${pkgName} 安装成功完成`
          sendLogToFrontend('success', successMsg)
        } else {
          const errorMsg = `${pkgName} 安装失败，退出码: ${code}`
          sendLogToFrontend('error', errorMsg)
        }

        resolve({ success, code, logs: [] })
      })
    })
  }
}

// 批量安装所有需要的包
async function installRequiredPackages(event = null) {
  // 发送开始安装日志
  const sendLogToFrontend = (type, message) => {
    if (event) {
      event.sender.send('install-log', { type, message })
    }
    // 同时输出到控制台
    if (type === 'error') {
      console.error(message)
    } else {
      console.log(message)
    }
  }

  sendLogToFrontend('info', '开始批量安装依赖包...')

  // 重置安装状态
  for (const pkg of Object.keys(installationStatus)) {
    installationStatus[pkg].installed =
      (await checkCommand(pkg === 'python' ? 'python3' : pkg)) !== null
    installationStatus[pkg].progress = installationStatus[pkg].installed ? 100 : 0
  }

  // 安装缺失的包
  const packagesToInstall = Object.entries(installationStatus)
    .filter(([, status]) => !status.installed)
    .map(([pkg]) => pkg)

  if (packagesToInstall.length === 0) {
    sendLogToFrontend('success', '所有依赖包已安装，无需重复安装')
    return { success: true, message: 'All required packages are already installed' }
  }

  sendLogToFrontend(
    'info',
    `发现 ${packagesToInstall.length} 个未安装的依赖包: ${packagesToInstall.join(', ')}`
  )

  try {
    for (const pkg of packagesToInstall) {
      sendLogToFrontend('info', `开始安装 ${pkg}...`)
      await installPackage(pkg, event)
      sendLogToFrontend('success', `${pkg} 安装完成`)
    }
    sendLogToFrontend('success', '所有依赖包安装完成！')
    return { success: true, message: 'All packages installed successfully' }
  } catch (error) {
    const errorMsg = `批量安装失败: ${error.message}`
    sendLogToFrontend('error', errorMsg)
    return { success: false, message: `Installation failed: ${error.message}` }
  }
}

// 应用语言探测 / 同步（i18n）
ipcMain.handle('app:getLocale', () => {
  try {
    return app.getLocale()
  } catch (err) {
    console.warn('[main] app:getLocale failed:', err?.message || err)
    return ''
  }
})

let __appLocale = null
ipcMain.handle('app:setLocale', (_event, locale) => {
  __appLocale = typeof locale === 'string' ? locale : null
  return __appLocale
})

// 打开新窗口
ipcMain.on('open-new-window', (_event, candidateUrl) => {
  const decision = classifyWindowOpen({
    ...createWindowPolicyContext(),
    candidateUrl
  })
  if (decision.action === 'open-external') {
    void Promise.resolve(shell.openExternal(decision.url)).catch(() => undefined)
  }
})

// ── spec-005: GitHave API token 管理 IPC ─────────────────────
ipcMain.handle('api-token:set', async (_event, payload) => {
  try {
    const token = typeof payload === 'string' ? payload : payload?.token || ''
    apiTokenStore.set(token)
    winstonLogger.log(
      'info',
      `[IPC api-token:set] memory token updated ${describeToken(apiTokenStore.get())}`
    )
    // 同步写 bin/config.yaml::api_token（best-effort，失败不阻塞）
    try {
      const configPath = getUserResourcePath('config.yaml')
      const result = await patchYamlApiToken(configPath, apiTokenStore.get())
      if (!result.ok) {
        winstonLogger.log('warn', `[IPC api-token:set] yaml patch failed: ${result.error}`)
      }
    } catch (err) {
      winstonLogger.log('warn', `[IPC api-token:set] yaml patch error: ${err.message}`)
    }
    return { ok: true }
  } catch (err) {
    winstonLogger.log('error', `[IPC api-token:set] error: ${err.message}`)
    return { ok: false, error: err.message }
  }
})

ipcMain.handle('api-token:clear', async () => {
  try {
    apiTokenStore.clear()
    winstonLogger.log('info', '[IPC api-token:clear] memory token cleared')
    try {
      const configPath = getUserResourcePath('config.yaml')
      const result = await patchYamlApiToken(configPath, '')
      if (!result.ok) {
        winstonLogger.log('warn', `[IPC api-token:clear] yaml patch failed: ${result.error}`)
      }
    } catch (err) {
      winstonLogger.log('warn', `[IPC api-token:clear] yaml patch error: ${err.message}`)
    }
    return { ok: true }
  } catch (err) {
    winstonLogger.log('error', `[IPC api-token:clear] error: ${err.message}`)
    return { ok: false, error: err.message }
  }
})

ipcMain.handle('api-token:get', () => {
  // 返回当前 token 给 renderer（用于启动期还原后双向校验，不写日志）
  return { token: apiTokenStore.get() }
})

ipcMain.handle('dialog:openDirectory', async (event, options) => {
  const focusedWindow = BrowserWindow.getFocusedWindow()
  return await dialog.showOpenDialog(focusedWindow, options)
})

ipcMain.handle('sys-config', async () => {
  let configPath = ''
  try {
    configPath = getUserResourcePath('config.yaml')
  } catch (err) {
    console.error('Error reading config.yaml:', err)
  }
  return {
    configPath
  }
})

ipcMain.handle('fm-config', async () => {
  let configPath = ''
  try {
    configPath = getUserResourcePath('fm.yaml')
  } catch (err) {
    console.error('Error reading config.yaml:', err)
  }
  return {
    configPath
  }
})

const localGoServices = {
  app: createGoService('app'),
  bot: createGoService('bot'),
  fm_http: createGoService('fm_http')
}
const serviceLabels = { app: '核心服务', bot: '消息服务', fm_http: '索引服务' }

function createGoService(service) {
  return createLocalGoService({
    service,
    configPath: getUserResourcePath(service === 'fm_http' ? 'fm.yaml' : 'config.yaml'),
    canStart: () => !isInstallingUpdate && !isPerformingExit,
    getToken: () => apiTokenStore.get()
  })
}

function logServiceStart(event, serviceName, type, message) {
  winstonLogger.log(type === 'error' ? 'warn' : 'info', '[start-' + serviceName + '] ' + message)
  if (event.sender.isDestroyed()) return
  try {
    event.sender.send('service-log', {
      serviceName,
      type,
      message,
      timestamp: new Date().toISOString()
    })
  } catch (error) {
    winstonLogger.log('warn', '服务日志窗口已关闭 ' + error.code)
  }
}

async function startLocalService(event, service, { configPath, launch }) {
  if (!getTrustedWorkspaceWindow(event))
    return { ...serviceFailure('ACCESS_DENIED'), started: false }
  if (service !== 'bot') {
    serviceLogEnabled = true
    clearTimeout(serviceLogTimer)
    serviceLogTimer = setTimeout(
      () => {
        serviceLogEnabled = false
        serviceLogListeners.clear()
        serviceLogTimer = null
      },
      10 * 60 * 1000
    )
  }
  const label = serviceLabels[service]
  logServiceStart(event, service, 'info', '正在启动' + label)
  const result = await localGoServices[service].start(configPath, launch)
  if (result.started) {
    logServiceStart(event, service, 'success', label + '已就绪')
  } else {
    logServiceStart(event, service, 'error', label + '启动失败。' + result.error)
  }
  return result
}

function startBotGoService(event, service, configPath) {
  return startLocalService(event, service, {
    configPath,
    launch: (config) =>
      spawnAndTrack(
        getExecutablePath(service),
        ['-config', config, '-db', getUserResourcePath('githave.db')],
        { detached: true }
      )
  })
}

function stopLocalService(event, service) {
  if (!getTrustedWorkspaceWindow(event))
    return { ...serviceFailure('ACCESS_DENIED'), stopped: false }
  return localGoServices[service].stop()
}

function checkLocalService(event, service) {
  if (!getTrustedWorkspaceWindow(event)) {
    return { ...serviceFailure('ACCESS_DENIED'), healthy: false, state: '服务异常' }
  }
  return localGoServices[service].health()
}

ipcMain.handle('start-bot', (event, configPath) => startBotGoService(event, 'bot', configPath))
ipcMain.handle('stop-bot', (event) => stopLocalService(event, 'bot'))
ipcMain.handle('check-bot-health', (event) => checkLocalService(event, 'bot'))

ipcMain.handle('start-app', (event, configPath) => startBotGoService(event, 'app', configPath))
ipcMain.handle('stop-app', (event) => stopLocalService(event, 'app'))
ipcMain.handle('check-app-health', (event) => checkLocalService(event, 'app'))

ipcMain.handle('start-fm_http', (event, configPath) =>
  startLocalService(event, 'fm_http', {
    configPath,
    launch: (config) => {
      const currentApiToken = apiTokenStore.get()
      winstonLogger.log(
        'info',
        '[IPC start-fm_http] inject API_TOKEN ' + describeToken(currentApiToken)
      )
      return spawnAndTrack(getExecutablePath('fm_http'), ['-config', config], {
        detached: true,
        env: {
          ...process.env,
          FM_PORT: String(FM_PORT),
          FAISS_SERVICE_PATH: getUserResourcePath('FAISSService'),
          API_TOKEN: currentApiToken
        }
      })
    }
  })
)
ipcMain.handle('stop-fm_http', (event) => stopLocalService(event, 'fm_http'))
ipcMain.handle('check-fm_http-health', (event) => checkLocalService(event, 'fm_http'))

ipcMain.handle('read-config', async (event, configPath = null) => {
  console.log('[IPC read-config] Received configPath:', configPath)
  try {
    if (!configPath) configPath = getUserResourcePath('config.yaml')
    const data = await fs.promises.readFile(configPath, 'utf-8')
    console.log('[IPC read-config] Read data successfully')
    return data
  } catch (err) {
    console.error('[IPC read-config] Error reading config.yaml:', err)
    throw err
  }
})

ipcMain.handle('read-fm-config', async (event, configPath = null) => {
  console.log('[IPC read-fm-config] Received fm configPath:', configPath)
  try {
    if (!configPath) configPath = getUserResourcePath('fm.yaml')
    const data = await fs.promises.readFile(configPath, 'utf-8')
    console.log('[IPC read-fm-config] Read fm data successfully')
    return data
  } catch (err) {
    console.error('[IPC read-fm-config] Error reading fm config.yaml:', err)
    throw err
  }
})

ipcMain.handle('read-directory', async (event, dirPath) => {
  try {
    const files = await fs.promises.readdir(dirPath)
    const results = await Promise.all(
      files.map(async (file) => {
        const filePath = path.join(dirPath, file)
        if (!existsSync(filePath)) {
          console.warn(`[IPC read-directory] File does not exist, skipping: ${filePath}`)
          return null
        }
        const stat = await fs.promises.stat(filePath)
        return {
          name: file,
          fullPath: filePath,
          isDirectory: stat.isDirectory()
        }
      })
    )
    return results.filter((item) => item !== null)
  } catch (err) {
    console.error('[IPC read-directory] Error reading directory:', err)
    throw err
  }
})

ipcMain.handle('read-file', async (event, filePath, options = {}) => {
  console.log('[IPC read-file] Received filePath:', filePath, options)
  try {
    let encoding = options.encoding !== undefined ? options.encoding : 'utf-8'
    let maxBytes = options.maxBytes
    if (encoding === null) {
      // 读取 Buffer
      const fd = await fs.promises.open(filePath, 'r')
      const stat = await fd.stat()
      const length = maxBytes ? Math.min(stat.size, maxBytes) : stat.size
      const buffer = Buffer.alloc(length)
      await fd.read(buffer, 0, length, 0)
      await fd.close()
      return buffer
    } else {
      // 读取字符串
      let data = await fs.promises.readFile(filePath, encoding)
      if (maxBytes) {
        data = data.slice(0, maxBytes)
      }
      return data
    }
  } catch (err) {
    console.error('[IPC read-file] Error reading file:', err)
    throw err
  }
})

// Handle image file reading as blob
ipcMain.handle('read-image-blob', async (event, filePath) => {
  console.log('[IPC read-image-blob] Received filePath:', filePath)
  try {
    // Read image file as buffer (binary data)
    const imageBuffer = await fs.promises.readFile(filePath)
    console.log('[IPC read-image-blob] Image file read successfully, size:', imageBuffer.length)

    // Convert buffer to base64
    const base64Data = imageBuffer.toString('base64')

    // Determine MIME type based on file extension
    const ext = path.extname(filePath).toLowerCase()
    let mimeType = 'image/jpeg' // default

    switch (ext) {
      case '.png':
        mimeType = 'image/png'
        break
      case '.jpg':
      case '.jpeg':
        mimeType = 'image/jpeg'
        break
      case '.gif':
        mimeType = 'image/gif'
        break
      case '.webp':
        mimeType = 'image/webp'
        break
      case '.svg':
        mimeType = 'image/svg+xml'
        break
      case '.bmp':
        mimeType = 'image/bmp'
        break
      default:
        mimeType = 'image/jpeg'
    }

    // Return data URL format
    return `data:${mimeType};base64,${base64Data}`
  } catch (err) {
    console.error('[IPC read-image-blob] Error reading image file:', err)
    throw err
  }
})

// Handle large file reading in chunks
ipcMain.handle('read-file-chunks', async (event, filePath, options = {}) => {
  console.log('[IPC read-file-chunks] Reading large file:', filePath)
  try {
    const stats = await fs.promises.stat(filePath)
    const fileSize = stats.size
    const encoding = options.encoding || 'utf-8'
    const chunkSize = 1024 * 1024 // 1MB chunks

    // For files smaller than 10MB, read the entire file
    if (fileSize < 10 * 1024 * 1024) {
      const content = await fs.promises.readFile(filePath, { encoding })
      return content
    }

    // For larger files, read the first portion (up to maxLines)
    const maxLines = options.maxLines || 1000
    const fileHandle = await fs.promises.open(filePath, 'r')
    const buffer = Buffer.alloc(chunkSize)
    let bytesRead = 0
    let content = ''
    let lineCount = 0

    try {
      while (lineCount < maxLines) {
        const { bytesRead: read } = await fileHandle.read(buffer, 0, chunkSize, bytesRead)
        if (read === 0) break // End of file

        const chunk = buffer.toString(encoding, 0, read)
        content += chunk

        // Count lines
        const lines = content.split(/\r?\n/)
        lineCount = lines.length

        if (lineCount >= maxLines) {
          // Truncate to maxLines
          content = lines.slice(0, maxLines).join('\n')
          break
        }

        bytesRead += read
        if (bytesRead >= fileSize) break // End of file
      }

      return content + '\n...\n(文件过大，仅显示部分内容)'
    } finally {
      await fileHandle.close()
    }
  } catch (error) {
    console.error('[IPC read-file-chunks] Error reading large file:', error)
    throw error
  }
})

ipcMain.handle('get-app-path', async (event, appName) => {
  console.log('[IPC get-app-path] Received appName:', appName)
  const command = process.platform === 'win32' ? `where ${appName}` : `which ${appName}`
  try {
    const stdout = await runCommand(
      command,
      process.platform !== 'win32' ? { PATH: `/usr/local/bin:${process.env.PATH}` } : process.env
    )
    if (!stdout) {
      throw new Error(`无法查找到 ${appName} 的路径`)
    }
    return stdout
  } catch (err) {
    throw new Error(`无法查找到 ${appName} 的路径: ${err.message}`)
  }
})

ipcMain.handle('check-path-exists', async (event, targetPath) => {
  console.log('[IPC check-path-exists] Received targetPath:', targetPath)
  const exists = existsSync(targetPath)
  console.log('[IPC check-path-exists] Path exists:', exists)
  return exists
})

ipcMain.handle('open-path-with-app', async (event, targetPath, appPath) => {
  console.log('[IPC open-path-with-app] Received targetPath:', targetPath, 'appPath:', appPath)
  try {
    const child = spawnAndTrack(appPath, [targetPath], { detached: true, stdio: 'ignore' })
    child.unref()
    console.log('[IPC open-path-with-app] Opened path successfully')
    return
  } catch (error) {
    console.error(`[IPC open-path-with-app] Error opening ${targetPath} with ${appPath}:`, error)
    throw error
  }
})

ipcMain.handle('open-path-with-bot', async (event, targetPath, botPath) => {
  console.log('[IPC open-path-with-bot] Received targetPath:', targetPath, 'appPath:', botPath)
  try {
    const child = spawnAndTrack(botPath, [targetPath], { detached: true, stdio: 'ignore' })
    child.unref()
    console.log('[IPC open-path-with-bot] Opened path successfully')
    return
  } catch (error) {
    console.error(`[IPC open-path-with-bot] Error opening ${targetPath} with ${botPath}:`, error)
    throw error
  }
})
/**
 * 保证返回一个可执行命令名或绝对路径，
 * which 找不到也返回命令名本身，让 shell 去 PATH 里找。
 */
async function resolveCommand(cmd) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      console.log(`[resolveCommand] Windows platform, resolving via 'where': ${cmd}`)
      exec(`where ${cmd}`, (error, stdout) => {
        if (!error && stdout && stdout.trim()) {
          const first = stdout.split(/\r?\n/).find(Boolean)
          console.log(`[resolveCommand] Resolved path (win): ${first ? first.trim() : cmd}`)
          resolve(first ? first.trim() : cmd)
        } else {
          console.log(`[resolveCommand] 'where' failed, fallback to cmd name: ${cmd}`)
          resolve(cmd)
        }
      })
      return
    }
    getSystemArchitecture().then((arch) => {
      console.log(`[resolveCommand] System architecture: ${arch}`)
      const command = `which ${cmd}`
      console.log(`[resolveCommand] Executing: ${command}`)
      exec(
        `bash -l -c "export PATH=$PATH:/opt/homebrew/bin:/usr/local/bin &&  ${command}"`,
        { env },
        (error, stdout, stderr) => {
          console.log(`stdout: ${stdout}`)
          console.error(`stderr: ${stderr}`)
          if (error || !stdout.trim()) {
            console.log(
              `[resolveCommand] Not found or error, returning original command: ${cmd} ${stdout} ${stderr}`,
              error ? error.message : ''
            )
            resolve(cmd)
          } else {
            console.log(`[resolveCommand] Resolved path: ${stdout.trim()}`)
            resolve(stdout.trim())
          }
        }
      )
    })
  })
}

let pandocPath = null
let gitPath = null
let ollamaPath = null

async function initPandocPath() {
  pandocPath = await resolveCommand('pandoc')
  console.log('[init][PandocPath] pandocPath:', pandocPath)
}

async function initGitPath() {
  gitPath = await resolveCommand('git')
  console.log('[init][GitPath] gitPath:', gitPath)
}

async function initOllamaPath() {
  ollamaPath = await resolveCommand('ollama')
  console.log('[init][OllamaPath] ollamaPath:', ollamaPath)
}

async function initPaths() {
  await initPandocPath()
  await initGitPath()
  await initOllamaPath()
}

async function getPandocPath() {
  return pandocPath
}

async function getGitPath() {
  return gitPath
}

async function getOllamaPath() {
  return ollamaPath
}

ipcMain.handle('check-ollama', async () => {
  // 获取 ollama 的路径，并正确等待 Promise 完成
  const ollamaCmd = await getOllamaPath()
  // 第一步：确认 ollama 可执行文件存在（即是否安装）
  try {
    // 调用 --version，比 serve 安全，不会占端口（加引号兼容空格路径）
    const actualPath = await checkCommand(ollamaCmd)
    const execPath = actualPath || ollamaCmd
    await execAsync(`"${execPath}" --version`)
  } catch (err) {
    console.error('[IPC check-ollama] ollama 未安装或无法执行:', err)
    return { installed: false, running: false }
  }

  // 第二步：检查默认端口（11434）是否有 ollama 进程在监听
  try {
    const result = await checkProcessByPort(11434, 'ollama')
    if (result.healthy) {
      return { installed: true, running: true, pid: result.pid }
    } else {
      console.log('[IPC check-ollama] ollama 已安装但未运行')
      return { installed: true, running: false }
    }
  } catch (err) {
    console.error('[IPC check-ollama] 检测端口时出错:', err)
    // 安装了但检测失败，也当作已安装未运行
    return { installed: true, running: false }
  }
})

// 解析 Ollama 列表输出为对象数组
async function parseOllamaList() {
  // 1. 拿到“命令名”或“绝对路径”
  const ollamaCmd = await getOllamaPath()

  // 2. 验证命令是否真的在 PATH 可用
  const actualPath = await checkCommand(ollamaCmd)
  if (!actualPath) {
    console.error(`[parseOllamaList] 找不到可执行文件: ${ollamaCmd}`)
    // 如果你希望前端拿到空数组，就 return []
    return []
    // 或者直接抛错： throw new Error('ollama 未安装或不在 PATH 中')
  }

  // 3. 真正执行 list（对路径加引号，兼容空格）
  try {
    const cmd = `"${actualPath}"`
    const { stdout, stderr } = await execAsync(`${cmd} list`)
    if (stderr) console.error('[parseOllamaList] stderr:', stderr)
    const lines = stdout.trim().split('\n')
    const dataLines = lines.slice(1).filter((line) => line.trim())
    return dataLines.map((line) => {
      const parts = line.split(/\s{2,}/)
      return { name: parts[0], id: parts[1], size: parts[2], modified: parts[3] }
    })
  } catch (err) {
    console.error('[parseOllamaList] 执行 list 时出错:', err)
    throw err
  }
}

ipcMain.handle('remove-models', async (event, modelName) => {
  try {
    const ollamaPath = await getOllamaPath()
    const actualPath = await checkCommand(ollamaPath)
    const execPath = actualPath || ollamaPath
    // 如果传入的是数组，则逐个卸载；否则视为单个模型名
    const models = Array.isArray(modelName) ? modelName : [modelName]

    for (const model of models) {
      winstonLogger.log('info', `[remove-models] 开始卸载模型: ${model}`)
      const proc = spawnAndTrack(execPath, ['rm', model])

      await new Promise((resolve, reject) => {
        proc.on('close', (code, signal) => {
          if (code === 0) {
            winstonLogger.log('info', `[remove-models] 模型 ${model} 卸载成功`)
            resolve()
          } else {
            const msg = `ollama rm ${model} 退出，退出码 ${code}${signal ? `，信号 ${signal}` : ''}`
            winstonLogger.log('error', `[remove-models] ${msg}`)
            reject(new Error(msg))
          }
        })
      })

      // 可选：如果需要在渲染进程显示进度
      // event.sender.send('remove-progress', { model, progress: 100 });
    }

    return { removed: true, models: models }
  } catch (err) {
    console.error('[remove-models] Error:', err)
    throw err
  }
})

// IPC：获取 Ollama 模型列表
ipcMain.handle('list-models', async () => {
  try {
    const list = await parseOllamaList()
    return list
  } catch (err) {
    console.error('[list-models] Error:', err)
    throw err
  }
})

// IPC：检测指定模型是否已安装
ipcMain.handle('check-model-installed', async (event, modelName) => {
  try {
    console.log('[IPC check-model-installed] Received model name:', modelName)
    const list = await parseOllamaList()
    if (list.some((item) => item.name === modelName)) {
      console.log('[IPC check-model-installed] Model is installed')
      return true
    }
    console.log('[IPC check-model-installed] Model is not installed')
    return false
  } catch (err) {
    console.error('[check-model-installed] Error:', err)
    throw err
  }
})

ipcMain.handle('check-model-deployment', async (event, requiredModelsList) => {
  console.log('[IPC check-model-deployment] Received models list:', requiredModelsList)
  try {
    const ollamaPath = await getOllamaPath()
    // 新增：解析实际可执行路径，兼容 Windows 未加入 PATH 的情况
    const actualPath = await checkCommand(ollamaPath)
    const execPath = actualPath || ollamaPath
    const stdout = await runCommand(`"${execPath}" list`)
    const deployed = requiredModelsList.every((modelName) =>
      stdout.toLowerCase().includes(modelName.toLowerCase())
    )
    console.log('[IPC check-model-deployment] Deployed:', deployed)
    return deployed
  } catch (err) {
    console.error('[check-model-deployment] Error:', err)
    throw err
  }
})

ipcMain.handle('install-models', async (event, modelsToInstall) => {
  console.log('[IPC install-models] Received models to install:', modelsToInstall)
  modelsToInstall = [...new Set(modelsToInstall)]
  const total = modelsToInstall.length
  return new Promise((resolve) => {
    async function installModel(index) {
      if (index >= total) {
        event.sender.send('install-progress', { progress: 100, model: '全部模型' })
        console.log('[IPC install-models] All models installed.')
        resolve(true)
        return
      }
      const model = modelsToInstall[index]
      console.log(`[IPC install-models] Installing model: ${model}`)
      const ollamaPath = await getOllamaPath()
      const actualPath = await checkCommand(ollamaPath)
      const execPath = actualPath || ollamaPath
      const pullProcess = spawnAndTrack(execPath, ['pull', model], { stdio: 'inherit' })
      let outputData = ''
      let lastModelProgress = 0
      pullProcess.stdout.on('data', (data) => {
        const chunk = data.toString()
        outputData += chunk
        const match = chunk.match(/(\d+)%/)
        if (match) {
          const modelProgress = parseInt(match[1])
          if (modelProgress > lastModelProgress) {
            lastModelProgress = modelProgress
            const overallProgress = Math.round((index * 100 + modelProgress) / total)
            event.sender.send('install-progress', { progress: overallProgress, model })
            console.log(
              `[IPC install-models] Model ${model} progress: ${modelProgress}% (Overall: ${overallProgress}%)`
            )
          }
        }
      })
      pullProcess.stderr.on('data', (data) => {
        const chunk = data.toString()
        outputData += chunk
        const match = chunk.match(/(\d+)%/)
        if (match) {
          const modelProgress = parseInt(match[1])
          if (modelProgress > lastModelProgress) {
            lastModelProgress = modelProgress
            const overallProgress = Math.round((index * 100 + modelProgress) / total)
            event.sender.send('install-progress', { progress: overallProgress, model })
            console.log(
              `[IPC install-models] Model ${model} progress: ${modelProgress}% (Overall: ${overallProgress}%)`
            )
          }
        }
      })
      pullProcess.on('close', () => {
        const overallProgress = Math.round(((index + 1) * 100) / total)
        event.sender.send('install-progress', { progress: overallProgress, model })
        if (outputData.toLowerCase().includes('success')) {
          console.log(
            `[IPC install-models] Model ${model} installed successfully. Final overall progress: ${overallProgress}%`
          )
          installModel(index + 1)
        } else {
          console.error(
            `[IPC install-models] Installation failed for model ${model}. Output:`,
            outputData
          )
          resolve(false)
        }
      })
    }
    if (total > 0) {
      installModel(0)
    } else {
      resolve(true)
    }
  })
})

ipcMain.handle('write-config', async (event, configPath = null, data) => {
  console.log('[IPC write-config] Received configPath:', configPath, 'data length:', data.length)
  try {
    if (!configPath) configPath = getUserResourcePath('config.yaml')
    await fs.promises.writeFile(configPath, data, 'utf-8')
    console.log('[IPC write-config] Write successful')
    return true
  } catch (err) {
    console.error('[IPC write-config] Error writing config.yaml:', err)
    throw err
  }
})

ipcMain.handle('get-resource-path', async (event, filePath) => {
  return getUserResourcePath(filePath)
})

ipcMain.handle('get-user-data-path', async () => {
  return app.getPath('userData')
})

// 获取Documents目录路径
ipcMain.handle('get-documents-path', async () => {
  return app.getPath('documents')
})

// 新增：检查 Python 是否安装

ipcMain.handle('check-python', async () => {
  // 先尝试 python 命令
  let pythonResult = spawnSync('python', ['--version'], { encoding: 'utf8' })
  // 如果 python 命令失败，则尝试 python3 命令
  if (pythonResult.error) {
    pythonResult = spawnSync('python3', ['--version'], { encoding: 'utf8' })
  }

  // 两个命令都失败的情况
  if (pythonResult.error) {
    console.error(`[IPC check-python] Python 检查失败:`, pythonResult.error)
    return { success: false, version: null }
  }

  const version = pythonResult.stdout.trim() || pythonResult.stderr.trim()
  return { success: true, version }
})
ipcMain.handle('save-file', async (event, filePath, data) => {
  console.log(`[IPC save-file] 保存文件: ${filePath}`)
  try {
    await fs.promises.writeFile(filePath, data, 'utf-8')
    return { success: true }
  } catch (err) {
    console.error(`[IPC save-file] 写入失败:`, err)
    // 抛出错误会在渲染进程里以 rejected Promise 的形式出现
    throw err
  }
})

// 文件操作相关接口
ipcMain.handle('create-directory', async (event, dirPath) => {
  console.log(`[IPC create-directory] 创建目录: ${dirPath}`)
  try {
    await fs.promises.mkdir(dirPath, { recursive: true })
    return { success: true }
  } catch (err) {
    console.error(`[IPC create-directory] 创建目录失败:`, err)
    throw err
  }
})

ipcMain.handle('delete-file', async (event, filePath) => {
  console.log(`[IPC delete-file] 删除文件: ${filePath}`)
  try {
    const stats = await fs.promises.stat(filePath)
    if (stats.isDirectory()) {
      await fs.promises.rmdir(filePath, { recursive: true })
    } else {
      await fs.promises.unlink(filePath)
    }
    return { success: true }
  } catch (err) {
    console.error(`[IPC delete-file] 删除失败:`, err)
    throw err
  }
})

ipcMain.handle('copy-file', async (event, sourcePath, targetPath) => {
  console.log(`[IPC copy-file] 复制文件: ${sourcePath} -> ${targetPath}`)
  try {
    await fs.promises.copyFile(sourcePath, targetPath)
    return { success: true }
  } catch (err) {
    console.error(`[IPC copy-file] 复制失败:`, err)
    throw err
  }
})

ipcMain.handle('move-file', async (event, sourcePath, targetPath) => {
  console.log(`[IPC move-file] 移动文件: ${sourcePath} -> ${targetPath}`)
  try {
    await fs.promises.rename(sourcePath, targetPath)
    return { success: true }
  } catch (err) {
    console.error(`[IPC move-file] 移动失败:`, err)
    throw err
  }
})

ipcMain.handle('show-item-in-folder', async (event, filePath) => {
  console.log(`[IPC show-item-in-folder] 在文件夹中显示: ${filePath}`)
  try {
    shell.showItemInFolder(filePath)
    return { success: true }
  } catch (err) {
    console.error(`[IPC show-item-in-folder] 显示失败:`, err)
    throw err
  }
})

ipcMain.handle('show-message-box', async (event, options) => {
  console.log(`[IPC show-message-box] 显示消息框`)
  try {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showMessageBox(win, options)
    return result
  } catch (err) {
    console.error(`[IPC show-message-box] 显示消息框失败:`, err)
    throw err
  }
})

// ─── 窗口缩放接口 ──────────────────────────────────────────────────────────
ipcMain.handle('set-zoom-factor', (event, factor) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win && win.webContents) {
    win.webContents.setZoomFactor(factor)
    return true
  }
  return false
})

ipcMain.handle('get-zoom-factor', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  return win && win.webContents ? win.webContents.getZoomFactor() : 1
})
/* 主窗口创建与页面加载 */

async function createStartupWindow() {
  const startupVariantStore = new StartupVariantStore({
    filePath: path.join(app.getPath('userData'), 'startup-variant.json')
  })
  const startupVariant = await startupVariantStore.selectForLaunch()
  const startupWindow = new BrowserWindow({
    width: 720,
    height: 440,
    minWidth: 720,
    minHeight: 440,
    maxWidth: 720,
    maxHeight: 440,
    center: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#f5edcf',
    webPreferences: {
      preload: path.join(__dirname, '../preload/startup.js'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDevelopment
    }
  })
  startupWindow.removeMenu()
  configureWindowNavigation(startupWindow, createWindowPolicyContext())
  startupWindow.once('ready-to-show', () => {
    if (!startupWindow.isDestroyed()) startupWindow.show()
  })

  try {
    if (isDevelopment && process.env.ELECTRON_RENDERER_URL) {
      const startupUrl = new URL('/startup.html', process.env.ELECTRON_RENDERER_URL)
      startupUrl.searchParams.set('variant', startupVariant)
      await startupWindow.loadURL(startupUrl.toString())
    } else {
      const startupPath = path.join(__dirname, '../renderer', 'startup.html')
      await startupWindow.loadFile(startupPath, { query: { variant: startupVariant } })
    }
  } catch (error) {
    if (!startupWindow.isDestroyed()) startupWindow.destroy()
    throw error
  }
  return startupWindow
}

async function createMainWindow() {
  const preload = path.join(__dirname, '../preload/index.js')
  const isWin = process.platform === 'win32'
  const isMac = process.platform === 'darwin'

  const win = new BrowserWindow({
    width: 1400,
    height: 1000,
    icon: path.join(__dirname, '../renderer/assets', 'banner_v3_low.png'),
    frame: isWin, // Windows 下展示系统窗口控制按钮
    titleBarStyle: isWin ? 'default' : 'hidden',
    autoHideMenuBar: isWin, // Windows 下自动隐藏菜单栏，但保留窗口控制按钮
    show: false,
    // 修复Mac和Windows系统下应用从导航栏和tab中消失的问题
    skipTaskbar: false,
    // 确保窗口始终显示在任务栏中
    type: isWin ? 'normal' : undefined, // Windows下使用normal类型窗口
    alwaysOnTop: false, // 不要始终置顶，但确保在任务栏中显示
    // Mac系统下设置Dock图标行为
    ...(isMac && {
      activatePolicy: 'regular', // 确保应用在Dock中显示
      dockVisibility: true // 确保Dock图标可见
    }),
    webPreferences: {
      preload: preload,
      sandbox: false,
      nodeIntegration: false,
      contextIsolation: true,
      devTools: true // 确保开发者工具可用
    }
  })
  configureWindowNavigation(win, createWindowPolicyContext())

  // 主窗口完成 handoff 并可见后再打开 DevTools；开发态重载或从托盘恢复时也会补开/聚焦。
  const disposeDevelopmentDevTools = installDevelopmentDevTools({
    environment: process.env,
    isDevelopment,
    win
  })

  // 监听窗口关闭事件，清理终端实例
  win.on('closed', () => {
    disposeDevelopmentDevTools()
    terminals.forEach((terminal, terminalId) => {
      try {
        terminal.kill()
        terminals.delete(terminalId)
      } catch (e) {
        console.error('窗口关闭时清理终端实例出错:', e)
      }
    })
  })
  return win
}

function registerStartupRetry({ startupWindow, runStartup }) {
  const channel = STARTUP_CHANNELS.RETRY
  let retryPromise = null
  let retriesRemaining = 1
  let disposed = false

  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (event) => {
    if (event.sender !== startupWindow.webContents) {
      throw new Error('unauthorized startup retry')
    }
    if (disposed || retryPromise || retriesRemaining < 1) {
      return Object.freeze({ accepted: false })
    }

    retriesRemaining -= 1
    retryPromise = Promise.resolve().then(runStartup)
    try {
      await retryPromise
      return Object.freeze({ accepted: true })
    } finally {
      retryPromise = null
    }
  })

  const dispose = () => {
    if (disposed) return
    disposed = true
    ipcMain.removeHandler(channel)
  }
  startupWindow.once('closed', dispose)
  return dispose
}

async function runStartupStages({ startup, win }) {
  startup.publish(STARTUP_STAGES.RESOURCES)
  await initializeUserDataBin()

  startup.publish(STARTUP_STAGES.ENVIRONMENT)
  await initPaths()
  await initBrewPath()

  startup.publish(STARTUP_STAGES.WORKSPACE)
  await loadMainInterface(win, { show: false })
}

async function loadMainInterface(win, { show = true } = {}) {
  try {
    if (isDevelopment && process.env['ELECTRON_RENDERER_URL']) {
      console.log('[main] load from dev server:', process.env['ELECTRON_RENDERER_URL'])
      await win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    } else {
      const indexPath = path.join(__dirname, '../renderer/index.html')
      console.log('[main] load main interface file:', indexPath)
      await win.loadFile(indexPath)
    }
    if (show) {
      if (!win.isVisible()) win.show()
      win.focus()
      dispatchDeepLinks()
    }
  } catch (error) {
    console.error('[main] 加载主界面失败:', error)
    winstonLogger.log('error', `[main] 加载主界面失败: ${error?.stack || error}`)
    throw error
  }
}

// 处理自动更新逻辑
function handleUpdate() {
  let availableUpdateInfo = null
  ipcMain.handle('check-update', async () =>
    paperclipUpgradeMainWiring.checkForUpdates('check-update')
  )

  ipcMain.handle('start-download', async () =>
    paperclipUpgradeMainWiring.downloadAndStage('start-download')
  )

  ipcMain.handle('cancel-update-download', () => ({
    cancelled: false,
    reason: 'paperclip-upgrade-managed'
  }))

  ipcMain.handle('open-mac-update', async () =>
    paperclipUpgradeMainWiring.authorizeAndInstall('open-mac-update')
  )

  ipcMain.handle('show-mac-update-in-folder', () => ({
    reason: 'paperclip-upgrade-managed',
    shown: false
  }))

  ipcMain.handle('open-mac-release-page', async () => {
    const version = availableUpdateInfo?.version || app.getVersion()
    await shell.openExternal(buildGitHubReleasePageUrl({ version }))
    return { opened: true }
  })

  ipcMain.handle('open-mac-update-and-quit', async () =>
    paperclipUpgradeMainWiring.authorizeAndInstall('open-mac-update-and-quit')
  )

  ipcMain.handle('quit-install', async () =>
    paperclipUpgradeMainWiring.authorizeAndInstall('quit-install')
  )
}

app.on('ready', async () => {
  console.log('[main] app ready')

  // 初始化自动更新
  handleUpdate()

  registerProtocol()
  let startupWindow = null
  try {
    startupWindow = await createStartupWindow()
  } catch (error) {
    console.error('[startup] 启动窗口不可用，将直接打开主界面:', error)
  }
  try {
    await preparePaperclipWorldArtifact()
  } catch (error) {
    console.error('[paperclip] verified runtime unavailable:', error?.code ?? error?.message)
  }
  attachPaperclipAssetProtocol()
  try {
    await attachPaperclipUiProtocol()
  } catch (error) {
    console.error('[paperclip] professional UI unavailable:', error?.code ?? error?.message)
  }

  // 在Windows和macOS下创建系统托盘
  if (process.platform === 'win32' || process.platform === 'darwin') {
    createTray()
  }

  // 创建应用菜单
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          {
            label: '退出',
            accelerator: 'Command+Q',
            click: () => {
              void showExitConfirmation().catch(logExitFailure)
            }
          }
        ]
      },
      {
        label: '编辑',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' }
        ]
      },
      {
        label: '窗口',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
      }
    ]
    const menu = Menu.buildFromTemplate(template)
    Menu.setApplicationMenu(menu)
  }

  let win = null
  try {
    mainWindowCreationPromise = (async () => {
      const mainWin = await createMainWindow()
      registerMainWindow(mainWin)
      return mainWin
    })()

    win = await mainWindowCreationPromise
  } catch (err) {
    console.error('初始化主窗口时出错:', err)
    if (startupWindow && !startupWindow.isDestroyed()) {
      startupWindow.webContents.send(STARTUP_CHANNELS.STATE, {
        stage: STARTUP_STAGES.FAILED,
        retryable: false
      })
    }
    mainWindowCreationPromise = null
    return
  } finally {
    mainWindowCreationPromise = null
  }

  if (!win) {
    console.error('主窗口初始化失败，终止启动流程')
    return
  }

  // Windows 冷启动：argv 里自带深链（第一个是 exe 路径，后面可能有 URL）
  if (process.platform === 'win32' && Array.isArray(process.argv)) {
    const deepLink = process.argv.find(
      (a) => typeof a === 'string' && a.startsWith(`${PROTOCOL}://`)
    )
    if (deepLink) queueDeepLink(deepLink)
  }

  if (!startupWindow || startupWindow.isDestroyed()) {
    try {
      await initializeUserDataBin()
      await initPaths()
      await initBrewPath()
      await loadMainInterface(win)
    } catch (error) {
      console.error('[startup] 无启动窗口时初始化失败:', error)
      if (!win.isDestroyed() && !win.isVisible()) win.show()
    }
    return
  }

  const startup = new StartupCoordinator({
    startupWindow,
    mainWindow: win,
    platform: process.platform,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  })
  let disposeRetry = () => {}
  const attemptStartup = async ({ retryableOnFailure = true } = {}) => {
    try {
      await runStartupStages({ startup, win })
      await startup.handoff()
      dispatchDeepLinks()
      disposeRetry()
    } catch (error) {
      winstonLogger.log('error', `[startup] ${error?.stack || error}`)
      startup.fail({ retryable: retryableOnFailure })
      throw error
    }
  }
  disposeRetry = registerStartupRetry({
    startupWindow,
    runStartup: () => attemptStartup({ retryableOnFailure: false })
  })

  try {
    await attemptStartup()
  } catch (error) {
    console.error('[startup] 首次启动未完成，等待用户重试:', error)
  }
})

// 处理程序退出事件
app.on('before-quit', async (event) => {
  console.log('before-quit事件触发')

  if (isInstallingUpdate || isPerformingExit) {
    console.log('更新安装或完全退出进行中，跳过普通退出确认')
    return
  }
  event.preventDefault()

  // 可见窗口显示确认对话框；隐藏窗口由同一函数直接执行有序停止。
  await showExitConfirmation().catch(logExitFailure)
})

app.on('window-all-closed', () => {
  // 在Windows和macOS下，所有窗口关闭时不退出程序，而是隐藏到托盘
  if (process.platform === 'win32' || process.platform === 'darwin') {
    console.log('所有窗口已关闭，程序继续在后台运行')
    return
  }
  // 在Linux下保持原有行为
  app.quit()
})

app.on('activate', async () => {
  console.log('应用被激活（点击Dock/任务栏图标）')

  // 如果没有窗口，创建一个新窗口
  if (BrowserWindow.getAllWindows().length === 0) {
    try {
      await ensureMainWindow()
      console.log('激活时创建了新窗口')
    } catch (err) {
      console.error('激活时确保主窗口失败:', err)
    }
  } else {
    // 如果有窗口但不可见，则显示并聚焦
    const win = await ensureMainWindow()
    if (win && !win.isVisible()) {
      console.log('激活时显示已有窗口')
      win.show()
      win.focus()
      // 更新托盘菜单状态
      scheduleTrayMenuUpdate()
    } else if (win) {
      // 窗口已存在且可见，确保聚焦
      console.log('激活时聚焦已有窗口')
      win.focus()
    }
  }
})

// 修复Mac和Windows系统下应用从导航栏和tab中消失的问题
if (process.platform === 'darwin') {
  // 防止应用被隐藏
  app.on('browser-window-blur', () => {
    // 确保应用在Dock中保持可见
    if (macTrayHideInProgress || macTrayHidden) {
      console.log('macOS: 忽略 Dock 显示请求（窗口已隐藏到托盘）')
      return
    }
    app.dock.show()
  })

  // 当应用被激活时确保窗口可见
  app.on('browser-window-focus', () => {
    if (macTrayHidden) {
      console.log('macOS: 主窗口隐藏到托盘，忽略自动显示')
      return
    }
    if (mainWindow && !mainWindow.isVisible()) {
      mainWindow.show()
    }
  })

  // 防止应用被隐藏
  // 不要设置为null，会导致类型错误
  app.dock.setMenu(Menu.buildFromTemplate([])) // 使用空菜单代替null
} else if (process.platform === 'win32') {
  // Windows系统下防止应用从任务栏消失
  app.on('browser-window-blur', () => {
    console.log('[main] Windows窗口失去焦点，确保任务栏图标可见')
    // 确保窗口在任务栏中保持可见
    if (mainWindow) {
      mainWindow.setSkipTaskbar(false)
    }
  })

  // 当窗口最小化时确保任务栏图标可见
  app.on('browser-window-minimize', () => {
    console.log('[main] Windows窗口最小化，确保任务栏图标可见')
    if (mainWindow) {
      mainWindow.setSkipTaskbar(false)
    }
  })

  // 当应用被激活时确保窗口可见且在任务栏中显示
  app.on('browser-window-focus', () => {
    console.log('[main] Windows窗口获得焦点，确保窗口可见')
    if (mainWindow) {
      if (!mainWindow.isVisible()) {
        mainWindow.show()
      }
      mainWindow.setSkipTaskbar(false)
    }
  })
}

async function createWindow() {
  const win = await createMainWindow()
  registerMainWindow(win)
  await initializeUserDataBin()
  await loadMainInterface(win)

  return win
}

// 开发环境下平滑退出
if (isDevelopment) {
  if (process.platform === 'win32') {
    process.on('message', (data) => {
      if (data === 'graceful-exit') void performExit().catch(logExitFailure)
    })
  } else {
    process.on('SIGTERM', () => void performExit().catch(logExitFailure))
  }
}

/**
 * 使用跨平台方法检查指定端口是否被目标进程监听
 * 对于类 Unix 系统，利用 lsof 检查
 * 对于 Windows 使用 netstat 和 tasklist（保持原有逻辑）
 *
 * @param {number} port - 要检查的端口号
 * @param {string} executableName - 目标可执行程序名称，如 'bot' 或 'app'
 * @returns {Promise<{healthy: boolean, pid?: number}>}
 */
async function checkProcessByPort(port, executableName) {
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execAsync(`netstat -ano -p tcp | findstr :${port}`)
      if (!stdout || stdout.trim() === '') {
        return { healthy: false }
      }
      const lines = stdout
        .trim()
        .split('\n')
        .map((line) => line.trim())
      for (const line of lines) {
        const parts = line.split(/\s+/)
        if (parts.length >= 5) {
          const state = parts[3]
          const pid = parts[4]
          if (state.toUpperCase() === 'LISTENING') {
            try {
              const { stdout: tasklistOutput } = await execAsync(
                `tasklist /FI "PID eq ${pid}" /FO CSV /NH`
              )
              const taskListLines = tasklistOutput.trim().split('\n')
              for (let taskLine of taskListLines) {
                taskLine = taskLine.trim()
                const columns = taskLine.split('","').map((s) => s.replace(/^"|"$/g, ''))
                if (columns.length > 0) {
                  const imageName = columns[0].toLowerCase()
                  if (imageName.includes(executableName.toLowerCase())) {
                    return { healthy: true, pid: parseInt(pid, 10) }
                  }
                }
              }
            } catch (innerErr) {
              console.error(`使用 tasklist 查询 PID ${pid} 时出错:`, innerErr)
            }
          }
        }
      }
      return { healthy: false }
    } catch (err) {
      console.error(`检查端口 ${port} 时出错:`, err)
      return { healthy: false }
    }
  } else {
    try {
      const { stdout, stderr } = await execAsync(`lsof -i :${port} -sTCP:LISTEN -n -P`)
      if (stderr) {
        console.warn(`lsof 错误: ${stderr}`)
      }
      const lines = stdout.split('\n').filter((line) => line.trim() !== '')
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].split(/\s+/)
        if (parts[0].toLowerCase().includes(executableName.toLowerCase())) {
          return { healthy: true, pid: parseInt(parts[1], 10) }
        }
      }
      return { healthy: false }
    } catch (err) {
      if (err.code === 1 && !err.stdout && !err.stderr) {
        return { healthy: false }
      }
      console.error(`检查端口 ${port} 时出错:`, err)
      return { healthy: false }
    }
  }
}

function hasExactWorkspaceTabKeys(value, expectedKeys) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) return false
  const sortedActual = [...actual].sort()
  const sortedExpected = [...expectedKeys].sort()
  return (
    sortedActual.length === sortedExpected.length &&
    sortedActual.every((key, index) => key === sortedExpected[index])
  )
}

ipcMain.on('workspace-tabs:begin', (event, descriptor) => {
  const trustedWindow = getTrustedWorkspaceWindow(event)
  event.returnValue = trustedWindow
    ? workspaceTabTransferBroker.begin({
        descriptor,
        sourceWebContentsId: event.sender.id
      })
    : { ok: false, error: 'UNTRUSTED_SENDER' }
})

ipcMain.handle('workspace-tabs:claim', async (event, payload) => {
  if (!getTrustedWorkspaceWindow(event)) {
    return { ok: false, error: 'UNTRUSTED_SENDER' }
  }
  if (!hasExactWorkspaceTabKeys(payload, ['transferId'])) {
    return { ok: false, error: 'TRANSFER_NOT_FOUND' }
  }
  return workspaceTabTransferBroker.claim({
    transferId: payload.transferId,
    targetWebContentsId: event.sender.id
  })
})

ipcMain.handle('workspace-tabs:acknowledge', async (event, payload) => {
  if (!getTrustedWorkspaceWindow(event)) {
    return { ok: false, error: 'UNTRUSTED_SENDER' }
  }
  if (!hasExactWorkspaceTabKeys(payload, ['transferId'])) {
    return { ok: false, error: 'TRANSFER_NOT_FOUND' }
  }
  const receipt = workspaceTabTransferBroker.acknowledge({
    transferId: payload.transferId,
    targetWebContentsId: event.sender.id
  })
  if (!receipt.ok) return receipt

  const source = webContents.fromId(receipt.sourceWebContentsId)
  if (source && !source.isDestroyed()) {
    source.send('workspace-tabs:completed', { transferId: receipt.transferId })
  }
  return { ok: true }
})

ipcMain.handle('workspace-tabs:cancel', async (event, payload) => {
  if (!getTrustedWorkspaceWindow(event)) {
    return { ok: false, error: 'UNTRUSTED_SENDER' }
  }
  if (!hasExactWorkspaceTabKeys(payload, ['transferId'])) {
    return { ok: false, error: 'TRANSFER_NOT_FOUND' }
  }
  return workspaceTabTransferBroker.cancel({
    transferId: payload.transferId,
    sourceWebContentsId: event.sender.id
  })
})

ipcMain.handle('workspace-tabs:detach', async (event, payload) => {
  if (!getTrustedWorkspaceWindow(event)) {
    return { ok: false, error: 'UNTRUSTED_SENDER' }
  }
  if (!hasExactWorkspaceTabKeys(payload, ['screenX', 'screenY', 'transferId'])) {
    return { ok: false, error: 'INVALID_DETACH_POINT' }
  }
  if (
    !Number.isFinite(payload.screenX) ||
    !Number.isFinite(payload.screenY) ||
    Math.abs(payload.screenX) > 100_000 ||
    Math.abs(payload.screenY) > 100_000
  ) {
    return { ok: false, error: 'INVALID_DETACH_POINT' }
  }

  const prepared = workspaceTabTransferBroker.prepareDetach({
    transferId: payload.transferId,
    sourceWebContentsId: event.sender.id
  })
  if (!prepared.ok) return prepared

  try {
    const created = await createWorkspaceTabWindow({
      descriptor: prepared.descriptor,
      point: { x: payload.screenX, y: payload.screenY },
      transferId: payload.transferId
    })
    return { ok: true, sessionId: created.sessionId }
  } catch (error) {
    console.error('[workspace-tabs] 创建独立窗口失败:', error)
    workspaceTabTransferBroker.releaseDetach({
      transferId: payload.transferId,
      sourceWebContentsId: event.sender.id
    })
    return { ok: false, error: 'WINDOW_CREATE_FAILED' }
  }
})

ipcMain.handle('workspace-tabs:bootstrap', async (event, payload) => {
  const workspaceWindow = getTrustedWorkspaceWindow(event)
  if (!workspaceWindow || payload !== undefined) {
    return { ok: false, error: 'UNTRUSTED_SENDER' }
  }
  return {
    ok: true,
    sessionId: workspaceWindow.metadata.sessionId,
    isPrimary: workspaceWindow.metadata.isPrimary,
    transferId: workspaceWindow.metadata.bootstrapTransferId
  }
})

// IDE 子窗口只接受闭合 route ID；Main 负责构造最终内部位置。
ipcMain.on('open-new-window-ide', (event, routeId) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return
  const policyContext = createWindowPolicyContext()
  let location
  try {
    location = buildInternalIdeLocation({ ...policyContext, routeId })
  } catch {
    return
  }

  const win = new BrowserWindow({
    width: 1440,
    height: 1000,
    frame: true,
    autoHideMenuBar: false,
    show: true,
    title: 'GitHave IDE',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      nativeWindowOpen: true
    }
  })
  configureWindowNavigation(win, policyContext)
  void win.loadURL(location.url)
})
ipcMain.handle('check-memory-flash', async (_event, args) => {
  const dir = args?.local_path
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || path.parse(dir).root === dir) {
    return { exists: false, indexing: false }
  }
  try {
    const index = inspectRepositoryIndexDetails(dir)
    return {
      exists: index.status === 'ready',
      indexing: index.indexing,
      hasDb: index.hasDatabase,
      hasFullIndex: index.hasFullIndex,
      moduleAnalyzing: index.moduleAnalyzing
    }
  } catch {
    return { exists: false, indexing: false }
  }
})

ipcMain.handle('checkPandocIPC', async () => {
  try {
    // 确保获取 pandoc 路径的时候正确等待 Promise 完成
    const pandocPath = await getPandocPath()
    const { stdout } = await execAsync(`"${pandocPath}" --version`)
    if (!stdout || !stdout.trim()) {
      return { installed: false }
    }
    const version = stdout.split('\n')[0]
    return { installed: true, version }
  } catch (err) {
    console.error('检查 Pandoc 失败：', err)
    return { installed: false }
  }
})

ipcMain.handle('checkGitIPC', async () => {
  try {
    // 确保获取 Git 路径的时候正确等待 Promise 完成
    const gitPath = await getGitPath()
    const { stdout } = await execAsync(`"${gitPath}" --version`)
    if (!stdout || !stdout.trim()) {
      return { installed: false }
    }
    const version = stdout.split('\n')[0]
    return { installed: true, version }
  } catch (err) {
    console.error('检查 Git 失败：', err)
    return { installed: false }
  }
})

/**
 * 初始化 userData 下的 bin 目录：
 * 逐个检查源目录（开发环境：app.getAppPath()/bin，
 * 生产环境：process.resourcesPath/app.asar.unpacked/bin）中的所有文件和文件夹，
 * 如果 userData 中不存在，则复制过去。
 */
async function initializeUserDataBin() {
  console.log('[initializeUserDataBin] 初始化 userData 下的 bin 目录...')
  const isProd = app.isPackaged
  const userDataPath = isProd ? app.getPath('userData') : path.join(app.getAppPath(), 'bin')
  const currentVersion = app.getVersion()
  const sourceBinPath = isProd
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'bin')
    : path.join(app.getAppPath(), 'bin')
  const result = await syncBundledBin({ sourceBinPath, userDataPath, currentVersion })
  console.log('[initializeUserDataBin] 同步结果：', result)
  console.log('[initializeUserDataBin] 初始化完成！')
}

// 检查依赖状态
ipcMain.handle('check-dependencies-status', async () => {
  return await checkDependenciesStatus()
})

// 安装所有缺失的依赖
ipcMain.handle('install-required-packages', async (event) => {
  return await installRequiredPackages(event)
})

// 安装单个包
ipcMain.handle('install-package', async (event, pkgName) => {
  if (!installationStatus[pkgName]) {
    return { success: false, message: `Unknown package: ${pkgName}` }
  }
  return await installPackage(pkgName, event)
})

// 检查 Homebrew 是否安装
ipcMain.handle('check-brew-installed', async () => {
  return await checkBrewInstalled()
})

ipcMain.handle('get-static-file-list', async (event, dirPath, subPath, idDir) => {
  try {
    const dir = getUserResourcePath(path.join(dirPath, subPath))
    const entries = await readdir(dir, { withFileTypes: true })
    const fileList = []

    for (const entry of entries) {
      const fullPath = path.resolve(dir, entry.name)
      const stats = await stat(fullPath)

      // 根据 idDir 的值决定是否跳过文件扫描
      if (idDir) {
        // 如果 idDir 为 true，跳过文件扫描，仅返回文件夹
        if (entry.isDirectory()) {
          fileList.push({
            name: entry.name,
            size: null, // 文件夹不提供大小
            creationDate: stats.birthtime,
            path: fullPath,
            type: 'directory',
            isDirectory: true
          })
        }
      } else {
        // 如果 idDir 为 false 或未传递，正常扫描文件和文件夹
        if (entry.isFile()) {
          fileList.push({
            name: entry.name,
            size: stats.size,
            creationDate: stats.birthtime,
            path: fullPath,
            type: 'file',
            isDirectory: false
          })
        } else if (entry.isDirectory()) {
          fileList.push({
            name: entry.name,
            size: null, // 文件夹不提供大小
            creationDate: stats.birthtime,
            path: fullPath,
            type: 'directory',
            isDirectory: true
          })
        }
      }
    }

    return fileList
  } catch (err) {
    console.error(`读取目录失败：${err.message}`)
    throw err
  }
})

// 创建递归函数，用于获取目录下的所有文件
const getFilesFromDirectory = (dirPath) => {
  let files = []

  // 读取目录内容
  const items = fs.readdirSync(dirPath)

  items.forEach((item) => {
    const fullPath = path.join(dirPath, item)
    const stats = fs.statSync(fullPath)

    // 如果是文件，加入到文件数组
    if (stats.isFile()) {
      files.push(fullPath)
    }
    // 如果是目录，递归读取该目录下的文件
    else if (stats.isDirectory()) {
      files = files.concat(getFilesFromDirectory(fullPath)) // 合并子目录文件
    }
  })

  return files
}

// 打包文件
ipcMain.handle('zip-files', (event, directory, output) => {
  try {
    // 确保目录存在
    if (!fs.existsSync(directory)) {
      throw new Error('目录不存在')
    }

    const zip = new AdmZip()
    const files = getFilesFromDirectory(directory) // 获取目录下的所有文件

    // 将文件添加到压缩包
    files.forEach((file) => zip.addLocalFile(file))

    zip.writeZip(output) // 保存压缩包

    return { success: true, message: '文件已成功压缩' }
  } catch (error) {
    return { success: false, message: error.message }
  }
})

// 解压文件
ipcMain.handle('unzip-file', (event, zipFile, outputDir) => {
  try {
    if (!fs.existsSync(zipFile)) {
      throw new Error('压缩文件不存在')
    }

    const zip = new AdmZip(zipFile)
    zip.extractAllTo(outputDir, true) // 解压文件到指定目录

    return { success: true, message: '文件已成功解压' }
  } catch (error) {
    return { success: false, message: error.message }
  }
})

// 打包文件为tar.gz
ipcMain.handle('tar-gz-files', async (event, directory, output) => {
  try {
    // 确保目录存在
    if (!fs.existsSync(directory)) {
      throw new Error('目录不存在')
    }

    // 使用tar库创建tar.gz压缩包
    await tar.create(
      {
        gzip: true,
        file: output,
        cwd: path.dirname(directory)
      },
      [path.basename(directory)]
    )

    return { success: true, message: '文件已成功压缩为tar.gz' }
  } catch (error) {
    return { success: false, message: error.message }
  }
})

// 解压tar.gz文件
ipcMain.handle('untar-gz-file', async (event, tarFile, outputDir, mode) => {
  try {
    if (mode === 'portal-index') {
      if (!getTrustedWorkspaceWindow(event)?.metadata.isPrimary) throw new Error('需要从主工作区确认')
      const backup = await portalImports.install(tarFile, outputDir, event.sender.id)
      return { success: true, backup }
    }
    if (!fs.existsSync(tarFile)) throw new Error('压缩文件不存在')

    // 确保输出目录存在
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true })
    }

    // 使用tar库解压tar.gz文件
    await tar.extract({
      file: tarFile,
      cwd: outputDir
    })

    return { success: true, message: '文件已成功解压' }
  } catch (error) {
    return { success: false, message: error.message }
  }
})

// Terminal management
const terminals = new Map() // 存储终端实例
let terminalCounter = 0 // 终端ID计数器

// Terminal IPC handlers
ipcMain.handle('terminal-init', async (event, { cwd, cols, rows, shell }) => {
  if (pty === null) {
    return { success: false, error: 'Terminal not initialized' }
  }
  try {
    const terminalId = `terminal_${++terminalCounter}`

    // 确定要使用的 shell
    let shellToUse
    if (shell) {
      shellToUse = shell
    } else if (process.platform === 'win32') {
      shellToUse = 'powershell.exe'
    } else {
      shellToUse = 'bash'
    }

    // 创建新的终端实例
    const terminal = pty.spawn(shellToUse, [], {
      name: 'xterm-color',
      cols: cols || 80,
      rows: rows || 24,
      cwd: cwd || process.cwd(),
      env: process.env
    })

    // 存储终端实例
    terminals.set(terminalId, terminal)

    // 监听终端输出
    terminal.on('data', (data) => {
      // 检查渲染进程是否已销毁
      if (!event.sender.isDestroyed()) {
        event.sender.send('terminal-data', { terminalId, data })
      }
    })

    // 监听终端退出
    terminal.on('exit', (code) => {
      terminals.delete(terminalId)
      // 检查渲染进程是否已销毁
      if (!event.sender.isDestroyed()) {
        event.sender.send('terminal-exit', { terminalId, code })
      }
    })

    return { success: true, terminalId }
  } catch (error) {
    console.error('Terminal init error:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('terminal-write', async (event, { terminalId, data }) => {
  if (pty === null) {
    return { success: false, error: 'Terminal not initialized' }
  }
  try {
    const terminal = terminals.get(terminalId)
    if (!terminal) {
      return { success: false, error: 'Terminal not found' }
    }

    terminal.write(data)
    return { success: true }
  } catch (error) {
    console.error('Terminal write error:', error)
    return { success: false, error: error.message }
  }
})

ipcMain.handle('terminal-resize', async (event, { terminalId, cols, rows }) => {
  try {
    const terminal = terminals.get(terminalId)
    if (!terminal) {
      return { success: false, error: 'Terminal not found' }
    }

    terminal.resize(cols, rows)
    return { success: true }
  } catch (error) {
    console.error('Terminal resize error:', error)
    return { success: false, error: error.message }
  }
})

// 清理终端实例的辅助函数
ipcMain.handle('terminal-destroy', async (event, { terminalId }) => {
  if (pty === null) {
    return { success: false, error: 'Terminal not initialized' }
  }
  try {
    const terminal = terminals.get(terminalId)
    if (terminal) {
      terminal.kill()
      terminals.delete(terminalId)
    }
    return { success: true }
  } catch (error) {
    console.error('Terminal destroy error:', error)
    return { success: false, error: error.message }
  }
})

// Git command IPC handler
ipcMain.handle('git-command', async (event, { command, cwd }) => {
  try {
    const gitPath = await getGitPath()
    const fullCommand = `${gitPath} ${command}`

    console.log('Executing git command:', fullCommand, 'in', cwd)

    const { stdout, stderr } = await execAsync(fullCommand, {
      cwd: cwd || process.cwd(),
      encoding: 'utf8'
    })

    return {
      success: true,
      output: stdout,
      error: stderr
    }
  } catch (error) {
    console.error('Git command error:', error)
    return {
      success: false,
      output: '',
      error: error.message
    }
  }
})

// Execute command IPC handler
ipcMain.handle('execute-command', async (event, command) => {
  try {
    console.log('Executing command:', command)

    const { stdout, stderr } = await execAsync(command, {
      encoding: 'utf8'
    })

    return {
      success: true,
      stdout: stdout,
      stderr: stderr
    }
  } catch (error) {
    console.error('Execute command error:', error)
    return {
      success: false,
      stdout: '',
      stderr: error.message
    }
  }
})

// 网络速度监控相关变量
let networkMonitorInterval = null
let previousNetworkStats = null

// 获取网络速度
ipcMain.handle('get-network-speed', async () => {
  try {
    const networkStats = await si.networkStats()
    const currentTime = Date.now()

    if (!networkStats || networkStats.length === 0) {
      return {
        success: false,
        error: '无法获取网络统计信息'
      }
    }

    // 获取主要网络接口的统计信息
    const mainInterface = networkStats[0]

    if (previousNetworkStats && previousNetworkStats.timestamp) {
      const timeDiff = (currentTime - previousNetworkStats.timestamp) / 1000 // 转换为秒
      const rxBytesDiff = mainInterface.rx_bytes - previousNetworkStats.rx_bytes
      const txBytesDiff = mainInterface.tx_bytes - previousNetworkStats.tx_bytes

      const downloadSpeed = rxBytesDiff / timeDiff // bytes/s
      const uploadSpeed = txBytesDiff / timeDiff // bytes/s

      // 更新之前的统计信息
      previousNetworkStats = {
        rx_bytes: mainInterface.rx_bytes,
        tx_bytes: mainInterface.tx_bytes,
        timestamp: currentTime
      }

      return {
        success: true,
        downloadSpeed: Math.max(0, downloadSpeed), // 确保不为负数
        uploadSpeed: Math.max(0, uploadSpeed),
        downloadSpeedFormatted: formatBytes(downloadSpeed) + '/s',
        uploadSpeedFormatted: formatBytes(uploadSpeed) + '/s',
        interface: mainInterface.iface
      }
    } else {
      // 首次调用，保存当前统计信息
      previousNetworkStats = {
        rx_bytes: mainInterface.rx_bytes,
        tx_bytes: mainInterface.tx_bytes,
        timestamp: currentTime
      }

      return {
        success: true,
        downloadSpeed: 0,
        uploadSpeed: 0,
        downloadSpeedFormatted: '0 B/s',
        uploadSpeedFormatted: '0 B/s',
        interface: mainInterface.iface
      }
    }
  } catch (error) {
    console.error('获取网络速度失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 开始网络速度监控
ipcMain.handle('start-network-monitor', async (event) => {
  try {
    // 如果已经在监控，先停止
    if (networkMonitorInterval) {
      clearInterval(networkMonitorInterval)
    }

    // 重置之前的统计信息
    previousNetworkStats = null

    // 每秒获取一次网络速度
    networkMonitorInterval = setInterval(async () => {
      try {
        const speedData = await si.networkStats()
        if (speedData && speedData.length > 0) {
          const currentTime = Date.now()
          const mainInterface = speedData[0]

          if (previousNetworkStats && previousNetworkStats.timestamp) {
            const timeDiff = (currentTime - previousNetworkStats.timestamp) / 1000
            const rxBytesDiff = mainInterface.rx_bytes - previousNetworkStats.rx_bytes
            const txBytesDiff = mainInterface.tx_bytes - previousNetworkStats.tx_bytes

            const downloadSpeed = Math.max(0, rxBytesDiff / timeDiff)
            const uploadSpeed = Math.max(0, txBytesDiff / timeDiff)

            // 发送速度数据到渲染进程
            event.sender.send('network-speed-update', {
              downloadSpeed,
              uploadSpeed,
              downloadSpeedFormatted: formatBytes(downloadSpeed) + '/s',
              uploadSpeedFormatted: formatBytes(uploadSpeed) + '/s',
              interface: mainInterface.iface
            })
          }

          previousNetworkStats = {
            rx_bytes: mainInterface.rx_bytes,
            tx_bytes: mainInterface.tx_bytes,
            timestamp: currentTime
          }
        }
      } catch (error) {
        console.error('网络监控错误:', error)
      }
    }, 1000)

    return { success: true }
  } catch (error) {
    console.error('启动网络监控失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 停止网络速度监控
ipcMain.handle('stop-network-monitor', async () => {
  try {
    if (networkMonitorInterval) {
      clearInterval(networkMonitorInterval)
      networkMonitorInterval = null
    }
    previousNetworkStats = null
    return { success: true }
  } catch (error) {
    console.error('停止网络监控失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 获取代理配置状态
ipcMain.handle('get-proxy-config', async () => {
  return {
    success: true,
    config: proxyConfig
  }
})

// 调试代理检测过程
ipcMain.handle('debug-proxy-detection', async () => {
  try {
    console.log('[Proxy] 开始调试代理检测过程...')

    // 检测VPN连接
    const vpnDetected = await detectVPNConnection()
    console.log('[Proxy] VPN检测结果:', vpnDetected)

    // 重新检测代理
    await detectSystemProxy()

    // 测试GitHub连接
    const testResult = await testGitHubConnection()

    return {
      success: true,
      config: proxyConfig,
      test: testResult,
      vpnDetected,
      debug: {
        platform: process.platform,
        envVars: {
          HTTP_PROXY: process.env.HTTP_PROXY,
          HTTPS_PROXY: process.env.HTTPS_PROXY,
          http_proxy: process.env.http_proxy,
          https_proxy: process.env.https_proxy
        }
      }
    }
  } catch (error) {
    console.error('[Proxy] 调试代理检测失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 重新检测代理设置
ipcMain.handle('re-detect-proxy', async () => {
  try {
    console.log('[Proxy] 重新检测代理设置...')
    await detectSystemProxy()
    await configureGitProxy()
    configureNodeProxy()

    const githubTest = await testGitHubConnection()
    return {
      success: true,
      config: proxyConfig,
      test: githubTest
    }
  } catch (error) {
    console.error('[Proxy] 重新检测代理失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 手动设置代理
ipcMain.handle('set-proxy', async (event, proxySettings) => {
  try {
    const { http, https } = proxySettings

    if (http) {
      proxyConfig.http = http
      process.env.HTTP_PROXY = http
      process.env.http_proxy = http
    }

    if (https) {
      proxyConfig.https = https
      process.env.HTTPS_PROXY = https
      process.env.https_proxy = https
    }

    proxyConfig.detected = true

    // 重新配置Git代理
    await configureGitProxy()

    // 重新配置Node.js代理
    configureNodeProxy()

    // 测试GitHub连接
    const githubTest = await testGitHubConnection()

    return {
      success: true,
      config: proxyConfig,
      test: githubTest
    }
  } catch (error) {
    console.error('[Proxy] 设置代理失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 清除代理设置
ipcMain.handle('clear-proxy', async () => {
  try {
    console.log('[Proxy] 清除代理设置...')

    // 清除环境变量
    delete process.env.HTTP_PROXY
    delete process.env.http_proxy
    delete process.env.HTTPS_PROXY
    delete process.env.https_proxy

    // 重置代理配置
    proxyConfig = {
      http: null,
      https: null,
      detected: false
    }

    // 清除Git代理设置
    const gitPath = await getGitPath()
    if (gitPath) {
      try {
        await runCommand(`${gitPath} config --global --unset http.proxy`)
        await runCommand(`${gitPath} config --global --unset https.proxy`)
        console.log('[Proxy] Git代理设置已清除')
      } catch (error) {
        console.warn('[Proxy] 清除Git代理设置失败:', error.message)
      }
    }

    return {
      success: true,
      config: proxyConfig
    }
  } catch (error) {
    console.error('[Proxy] 清除代理失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 启动服务日志监听
ipcMain.handle('start-service-log', async (event) => {
  try {
    serviceLogEnabled = true

    // 检查是否已经添加过此监听器
    if (serviceLogListeners.has(event.sender)) {
      console.log('服务日志监听器已存在，跳过重复添加')
    } else {
      serviceLogListeners.add(event.sender)
      console.log('服务日志监听已启动，监听器数量:', serviceLogListeners.size)
    }

    return { success: true }
  } catch (error) {
    console.error('启动服务日志监听失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 停止服务日志监听
ipcMain.handle('stop-service-log', async () => {
  try {
    serviceLogEnabled = false
    serviceLogListeners.clear()

    // 清除计时器（如果存在）
    if (serviceLogTimer) {
      clearTimeout(serviceLogTimer)
      serviceLogTimer = null
    }

    console.log('服务日志监听已停止')
    return { success: true }
  } catch (error) {
    console.error('停止服务日志监听失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 启动Winston日志监听 - 新增接口
ipcMain.handle('start-winston-log', async (event) => {
  try {
    winstonLogEnabled = true

    // 检查是否已经添加过此监听器
    if (winstonLogListeners.has(event.sender)) {
      console.log('Winston日志监听器已存在，跳过重复添加')
    } else {
      winstonLogListeners.add(event.sender)
      console.log('Winston日志监听已启动，监听器数量:', winstonLogListeners.size)
    }

    return { success: true }
  } catch (error) {
    console.error('启动Winston日志监听失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 停止Winston日志监听 - 新增接口
ipcMain.handle('stop-winston-log', async () => {
  try {
    winstonLogEnabled = false
    winstonLogListeners.clear()

    console.log('Winston日志监听已停止')
    return { success: true }
  } catch (error) {
    console.error('停止Winston日志监听失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 启动子进程日志监听 - 新增接口
ipcMain.handle('start-child-process-log', async (event) => {
  try {
    // 设置启用标志
    childProcessLogEnabled = true

    // 将发送者添加到监听者集合
    if (childProcessLogListeners.has(event.sender)) {
      console.log('子进程日志监听器已存在，跳过重复添加')
    } else {
      childProcessLogListeners.add(event.sender)
      console.log('子进程日志监听已启动，监听器数量:', childProcessLogListeners.size)
    }

    // 遍历所有现有的子进程，为它们添加日志处理
    childProcesses.forEach((proc) => {
      // 如果已经有监听器，跳过
      if (proc._logListenersAttached) return

      if (proc.stdout) {
        const onStdoutData = (chunk) => {
          const dataStr = chunk.toString()
          const trimmed = dataStr.trim()
          if (!trimmed) return
          if (childProcessLogEnabled && childProcessLogListeners.size > 0) {
            const logData = {
              serviceName: normalizeServiceTag(proc.tag),
              type: parseLogLevel(trimmed, 'info'),
              message: trimmed,
              timestamp: new Date().toISOString()
            }

            // 使用Array.from创建一个副本进行迭代，避免在迭代过程中修改集合
            Array.from(childProcessLogListeners).forEach((sender) => {
              try {
                // 检查sender是否已被销毁
                if (sender.isDestroyed()) {
                  // 如果已被销毁，从集合中移除
                  childProcessLogListeners.delete(sender)
                  console.log('已移除已销毁的子进程日志监听器')
                } else {
                  sender.send('child-process-log', logData)
                }
              } catch (err) {
                console.error('发送子进程日志失败:', err)
                // 出错时也从集合中移除该sender，避免持续刷屏
                childProcessLogListeners.delete(sender)
                console.log('已移除失效的子进程日志监听器')
              }
            })
          }
        }

        proc.stdout.on('data', onStdoutData)
        proc._stdoutHandler = onStdoutData
      }

      if (proc.stderr) {
        const onStderrData = (chunk) => {
          const dataStr = chunk.toString()
          const trimmed = dataStr.trim()
          if (!trimmed) return
          if (childProcessLogEnabled && childProcessLogListeners.size > 0) {
            const logData = {
              serviceName: normalizeServiceTag(proc.tag),
              type: parseLogLevel(trimmed, 'info'),
              message: trimmed,
              timestamp: new Date().toISOString()
            }

            // 使用Array.from创建一个副本进行迭代，避免在迭代过程中修改集合
            Array.from(childProcessLogListeners).forEach((sender) => {
              try {
                // 检查sender是否已被销毁
                if (sender.isDestroyed()) {
                  // 如果已被销毁，从集合中移除
                  childProcessLogListeners.delete(sender)
                  console.log('已移除已销毁的子进程日志监听器')
                } else {
                  sender.send('child-process-log', logData)
                }
              } catch (err) {
                console.error('发送子进程日志失败:', err)
                // 出错时也从集合中移除该sender，避免持续刷屏
                childProcessLogListeners.delete(sender)
                console.log('已移除失效的子进程日志监听器')
              }
            })
          }
        }

        proc.stderr.on('data', onStderrData)
        proc._stderrHandler = onStderrData
      }

      proc._logListenersAttached = true
    })

    return { success: true }
  } catch (error) {
    console.error('启动子进程日志监听失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 停止子进程日志监听 - 新增接口
ipcMain.handle('stop-child-process-log', async () => {
  try {
    // 设置禁用标志
    childProcessLogEnabled = false

    // 清除所有监听器
    childProcessLogListeners.clear()

    // 遍历所有子进程，移除日志处理器
    childProcesses.forEach((proc) => {
      if (!proc._logListenersAttached) return

      if (proc.stdout && proc._stdoutHandler) {
        proc.stdout.removeListener('data', proc._stdoutHandler)
        delete proc._stdoutHandler
      }

      if (proc.stderr && proc._stderrHandler) {
        proc.stderr.removeListener('data', proc._stderrHandler)
        delete proc._stderrHandler
      }

      proc._logListenersAttached = false
    })

    console.log('子进程日志监听已停止')
    return { success: true }
  } catch (error) {
    console.error('停止子进程日志监听失败:', error)
    return {
      success: false,
      error: error.message
    }
  }
})

// 格式化字节数
function formatBytes(bytes) {
  if (bytes === 0) return '0 B'

  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

// 黑名单：无法当纯文本读取的 MIME
const blackMimeList = [
  // ---- 通配前缀（以 * 结尾表示 startsWith）----
  'image/*',
  'audio/*',
  'video/*',
  'font/*',
  'model/*',

  // ---- 精确 MIME ----
  // 压缩 & 打包
  'application/zip',
  'application/x-7z-compressed',
  'application/x-rar-compressed',
  'application/x-tar',
  'application/x-bzip2',
  'application/x-gzip',
  'application/x-xz',
  'application/zstd',
  // 可执行 / 安装包
  'application/x-msdownload',
  'application/x-executable',
  'application/vnd.android.package-archive',
  'application/x-cab',
  'application/x-debian-package',
  'application/x-redhat-package-manager',
  'application/x-iso9660-image',
  // 办公文档（ZIP-based OPC）
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.ms-excel',
  // PDF / 矢量二进制
  'application/pdf',
  // 数据库 & 二进制格式
  'application/x-sqlite3',
  'application/vnd.parquet',
  // 字体
  'font/ttf',
  'font/otf',
  'font/woff',
  'font/woff2',
  // 其它通用二进制
  'application/octet-stream',
  // ELF
  'application/x-elf',
  'application/x-mach-binary'
]

const textLikeMimeSet = new Set([
  // 非 text/ 但本质文本
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/x-yaml',
  'application/x-sh',
  'application/javascript',
  'application/ecmascript',
  'application/x-www-form-urlencoded',
  'image/svg+xml',
  'model/gltf+json'
])

const isBinaryByBlacklist = (mime) => {
  // 前缀规则
  for (const rule of blackMimeList) {
    if (rule.endsWith('/*')) {
      const prefix = rule.slice(0, -2)
      if (mime.startsWith(prefix)) return true
    } else if (mime === rule) {
      return true
    }
  }
  return false
}
ipcMain.handle('is-text-file', async (_e, filePath) => {
  try {
    const stats = await stat(filePath)
    if (stats.isDirectory()) {
      console.log(`[is-text-file] ${filePath} 是目录，判定为非文本`)
      return false
    }

    // ① 魔数优先
    const kind = await fileTypeFromFile(filePath)
    if (kind?.mime) {
      console.log(`[is-text-file] 魔数识别 mime: ${kind.mime}`)
      if (kind.mime.startsWith('text/')) {
        console.log(`[is-text-file] 魔数判定为文本`)
        return true
      }
      if (textLikeMimeSet.has(kind.mime)) {
        console.log(`[is-text-file] 魔数判定为类文本`)
        return true
      }
      if (isBinaryByBlacklist(kind.mime)) {
        console.log(`[is-text-file] 魔数黑名单判定为二进制`)
        return false
      }
    } else {
      console.log(`[is-text-file] 魔数识别失败，尝试 buffer 识别`)
      try {
        // 超时包装
        const result = await Promise.race([
          (async () => {
            const fd = await fs.promises.open(filePath, 'r')
            const buffer = Buffer.alloc(50)
            const { bytesRead } = await fd.read(buffer, 0, 50, 0)
            await fd.close()
            console.log(`[is-text-file] buffer 读取 ${filePath} 前 50 字节:`, buffer)
            // 如果文件为空（实际读取字节数为0），判定为文本
            if (bytesRead === 0) {
              console.log(`[is-text-file] 文件为空，判定为文本`)
              return 'text'
            }
            // 只处理实际读取的字节
            const actualBuffer = buffer.slice(0, bytesRead)
            // 尝试utf8解码
            let text = actualBuffer.toString('utf8')
            // 判断是否有大量不可打印字符
            const nonPrintable = text.split('').filter((c) => {
              const code = c.charCodeAt(0)
              // 允许常见换行、制表符、回车
              if (code === 9 || code === 10 || code === 13) return false
              // 可打印ASCII和常见Unicode
              return code < 32 || (code >= 127 && code < 0xa0)
            }).length
            const ratio = nonPrintable / text.length
            console.log(`[is-text-file] buffer 可打印率: ${(1 - ratio) * 100}%`)
            // 若可打印率高于50%，判定为文本
            if (ratio < 0.5) {
              console.log(`[is-text-file] buffer 判定为文本`)
              return 'text'
            } else {
              console.log(`[is-text-file] buffer 判定为二进制`)
              return 'binary'
            }
          })(),
          new Promise((resolve) => setTimeout(() => resolve('timeout'), 2000))
        ])
        if (result === 'text') return true
        if (result === 'binary' || result === 'timeout') {
          if (result === 'timeout') {
            console.warn(`[is-text-file] buffer 读取超时，自动判为二进制`)
          }
          return false
        }
      } catch (e) {
        console.warn(`[is-text-file] buffer 魔数识别异常:`, e)
      }
    }

    // ② 后缀兜底
    const mime = lookup(filePath) || ''
    console.log(`[is-text-file] 后缀识别 mime: ${mime}`)
    if (mime.startsWith('text/')) {
      console.log(`[is-text-file] 后缀判定为文本`)
      return true
    }
    if (textLikeMimeSet.has(mime)) {
      console.log(`[is-text-file] 后缀判定为类文本`)
      return true
    }
    if (isBinaryByBlacklist(mime)) {
      console.log(`[is-text-file] 后缀黑名单判定为二进制`)
      return false
    }
    if (!mime || mime == undefined || mime == null || mime == '') {
      // 文本扩展名白名单
      const textExts = new Set([
        '.go',
        '.c',
        '.cpp',
        '.h',
        '.hpp',
        '.rs',
        '.swift',
        '.py',
        '.js',
        '.ts',
        '.jsx',
        '.tsx',
        '.java',
        '.kt',
        '.rb',
        '.php',
        '.sh',
        '.bat',
        '.pl',
        '.cs',
        '.json',
        '.xml',
        '.yml',
        '.yaml',
        '.md',
        '.txt',
        '.ini',
        '.conf',
        '.log',
        '.csv',
        '.toml',
        '.makefile',
        '.mk',
        '.dockerfile',
        '.gradle',
        '.properties',
        '.gitignore',
        '.gitattributes',
        '.editorconfig',
        '.vscode',
        '.eslintrc',
        '.prettierrc',
        '.babelrc',
        '.env',
        '.npmrc',
        '.lock',
        '.rst',
        '.tex',
        '.scss',
        '.sass',
        '.less',
        '.styl'
      ])
      const ext = path.extname(filePath).toLowerCase()
      if (textExts.has(ext)) {
        console.log(`[is-text-file] 扩展名白名单判定为文本: ${ext}`)
        return true
      }
      console.log(`[is-text-file] 后缀无法识别，默认为二进制`)
      return false
    }
    console.log(`[is-text-file] 未知类型，默认判定为二进制`)
    return false
  } catch (err) {
    console.error('[is-text-file] 检测失败:', err)
    return false
  }
})
console.log('main/index.js loaded!')
