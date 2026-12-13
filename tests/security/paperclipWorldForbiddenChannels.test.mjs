import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  digestCanonicalJson,
  validateFutureSurfaceContract,
  validateOperationCatalogContract
} from '../../scripts/lib/paperclipFutureContractValidator.mjs'
import { validateLockedOperationAuthority } from '../../scripts/paperclip/verify-operation-catalog.mjs'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const bridgePath = path.join(repositoryRoot, 'src/preload/paperclipWorld.js')
const protocolPath = path.join(repositoryRoot, 'src/main/security/paperclipWorldProtocol.js')
const runtimePath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldRuntime.js')
const sessionPath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldSession.js')
const injectorPath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldInjector.js')
const worldManifestPath = path.join(repositoryRoot, 'config/paperclip-world-capabilities.json')
const surfaceManifestPath = path.join(repositoryRoot, 'config/paperclip-surface-capabilities.json')
const operationCatalogPath = path.join(repositoryRoot, 'config/paperclip-transport-operations.json')
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json')

const mainSource = fs.readFileSync(mainPath, 'utf8')
const preloadSource = fs.readFileSync(preloadPath, 'utf8')
const bridgeSource = fs.readFileSync(bridgePath, 'utf8')
const protocolSource = fs.readFileSync(protocolPath, 'utf8')
const runtimeSource = fs.readFileSync(runtimePath, 'utf8')
const sessionSource = fs.readFileSync(sessionPath, 'utf8')
const injectorSource = fs.readFileSync(injectorPath, 'utf8')
const worldManifest = JSON.parse(fs.readFileSync(worldManifestPath, 'utf8'))
const mainAst = acorn.parse(mainSource, { ecmaVersion: 'latest', sourceType: 'module' })

function walk(value, visitor) {
  if (Array.isArray(value)) {
    for (const entry of value) walk(entry, visitor)
    return
  }
  if (value === null || typeof value !== 'object') return
  visitor(value)
  for (const child of Object.values(value)) walk(child, visitor)
}

function memberName(node) {
  if (node?.type !== 'MemberExpression' || node.computed) return null
  if (node.object?.type !== 'Identifier' || node.property?.type !== 'Identifier') return null
  return `${node.object.name}.${node.property.name}`
}

function literalCalls(objectName, methods) {
  const calls = []
  walk(mainAst, (node) => {
    if (node.type !== 'CallExpression') return
    const callee = memberName(node.callee)
    if (!callee || !methods.map((method) => `${objectName}.${method}`).includes(callee)) return
    const channel = node.arguments[0]
    if (channel?.type !== 'Literal' || typeof channel.value !== 'string') return
    calls.push({ channel: channel.value, method: callee.split('.')[1], node })
  })
  return calls
}

function objectProperty(objectNode, propertyName) {
  if (objectNode?.type !== 'ObjectExpression') return null
  const property = objectNode.properties.find((entry) => {
    if (entry.type !== 'Property' || entry.computed) return false
    return entry.key?.name === propertyName || entry.key?.value === propertyName
  })
  return property?.value || null
}

function functionSource(name) {
  let match = null
  walk(mainAst, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `missing function ${name}`)
  return mainSource.slice(match.start, match.end)
}

const boundedId = () => ({ type: 'string', maxLength: 128 })
const boundedString = (maxLength) => ({ type: 'string', maxLength })
const boundedInteger = (minimum, maximum) => ({ type: 'integer', minimum, maximum })

function closedObject(required = [], properties = {}) {
  return {
    type: 'object',
    additionalProperties: false,
    required,
    properties
  }
}

function methodContract(surface, key, channel, direction, invocation) {
  const slug = key.replace(/[A-Z]/g, (value) => `-${value.toLowerCase()}`)
  const prefix = `paperclip.${surface}.${slug}`
  return {
    key,
    channel,
    direction,
    invocation,
    requestSchemaId: `${prefix}.request.v1`,
    resultSchemaId: invocation === 'invoke' ? `${prefix}.result.v1` : null,
    eventSchemaId: invocation === 'subscription' ? `${prefix}.event.v1` : null,
    maxRequestBytes: 4096,
    maxResultBytes: invocation === 'invoke' ? 262144 : 0,
    maxEventBytes: invocation === 'subscription' ? 262144 : 0
  }
}

function shellMethods() {
  return [
    methodContract('shell', 'mount', 'githave-paperclip-shell:mount', 'renderer-to-main', 'invoke'),
    methodContract(
      'shell',
      'navigate',
      'githave-paperclip-shell:navigate',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'shell',
      'setTheme',
      'githave-paperclip-shell:set-theme',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'shell',
      'setLocale',
      'githave-paperclip-shell:set-locale',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'shell',
      'dispose',
      'githave-paperclip-shell:dispose',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'shell',
      'onHostIntent',
      'githave-paperclip-shell:host-intent',
      'main-to-renderer',
      'subscription'
    ),
    methodContract(
      'shell',
      'ackHostIntent',
      'githave-paperclip-shell:host-intent-ack',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'shell',
      'redeemLaunchGrant',
      'githave-paperclip-shell:launch-grant-redeem',
      'renderer-to-main',
      'invoke'
    )
  ]
}

function resourceMethods() {
  return [
    methodContract(
      'resources',
      'onTerminalEvent',
      'githave-paperclip-resource:terminal-event',
      'main-to-renderer',
      'subscription'
    ),
    methodContract(
      'resources',
      'writeTerminal',
      'githave-paperclip-resource:terminal-write',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'resources',
      'resizeTerminal',
      'githave-paperclip-resource:terminal-resize',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'resources',
      'listFiles',
      'githave-paperclip-resource:file-list',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'resources',
      'readFileChunk',
      'githave-paperclip-resource:file-read-chunk',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'resources',
      'getReviewDocument',
      'githave-paperclip-resource:review-document',
      'renderer-to-main',
      'invoke'
    ),
    methodContract(
      'resources',
      'closeSession',
      'githave-paperclip-resource:session-close',
      'renderer-to-main',
      'invoke'
    )
  ]
}

function buildSurfaceSchemas(methods) {
  const schemas = {}
  for (const method of methods) {
    for (const schemaId of [method.requestSchemaId, method.resultSchemaId, method.eventSchemaId]) {
      if (schemaId !== null) schemas[schemaId] = closedObject()
    }
  }
  schemas['paperclip.internal.activation-challenge.v1'] = closedObject(
    [
      'activationControlId',
      'challengeId',
      'generation',
      'instanceId',
      'method',
      'protocolVersion',
      'requestPayload'
    ],
    {
      activationControlId: boundedId(),
      challengeId: boundedId(),
      generation: boundedInteger(1, Number.MAX_SAFE_INTEGER),
      instanceId: boundedId(),
      method: { type: 'string', enum: ['host.openTerminal'], maxLength: 128 },
      protocolVersion: boundedInteger(1, 1),
      requestPayload: closedObject(['companyId', 'projectId', 'issueId', 'workspaceId'], {
        companyId: boundedId(),
        projectId: boundedId(),
        issueId: boundedId(),
        workspaceId: boundedId()
      })
    }
  )
  schemas['paperclip.internal.activation-redeem.v1'] = closedObject(
    [
      'activationControlId',
      'challengeId',
      'clickNonce',
      'generation',
      'instanceId',
      'method',
      'requestPayload',
      'sessionId'
    ],
    {
      activationControlId: boundedId(),
      challengeId: boundedId(),
      clickNonce: boundedId(),
      generation: boundedInteger(1, Number.MAX_SAFE_INTEGER),
      instanceId: boundedId(),
      method: { type: 'string', enum: ['host.openTerminal'], maxLength: 128 },
      requestPayload: closedObject(['companyId', 'projectId', 'issueId', 'workspaceId'], {
        companyId: boundedId(),
        projectId: boundedId(),
        issueId: boundedId(),
        workspaceId: boundedId()
      }),
      sessionId: boundedId()
    }
  )
  return schemas
}

function lifecycleEntityIdsSchema() {
  return closedObject([], {
    companyId: boundedId(),
    issueId: boundedId(),
    projectId: boundedId(),
    runId: boundedId(),
    skillId: boundedId()
  })
}

function hostEntityIdsSchema() {
  return closedObject([], {
    companyId: boundedId(),
    fileId: boundedId(),
    issueId: boundedId(),
    projectId: boundedId(),
    runId: boundedId(),
    snapshotRequestId: boundedId(),
    workspaceId: boundedId()
  })
}

function locationSchema() {
  return closedObject(['entityIds', 'revision', 'view'], {
    entityIds: lifecycleEntityIdsSchema(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER),
    view: {
      type: 'string',
      enum: ['tasks', 'agents', 'skills', 'approvals', 'costs', 'activity', 'project', 'settings'],
      maxLength: 16
    }
  })
}

function setShellSchemas(schemas, methods) {
  const byKey = Object.fromEntries(methods.map((entry) => [entry.key, entry]))
  schemas[byKey.mount.requestSchemaId] = closedObject(
    ['initialLocation', 'instanceId', 'portalId', 'revision', 'rootId', 'theme'],
    {
      initialLocation: locationSchema(),
      instanceId: boundedId(),
      portalId: boundedId(),
      revision: boundedInteger(0, Number.MAX_SAFE_INTEGER),
      rootId: boundedId(),
      theme: { type: 'string', enum: ['dark', 'light', 'system'], maxLength: 6 }
    }
  )
  schemas[byKey.mount.resultSchemaId] = closedObject(
    ['generation', 'instanceId', 'mounted', 'revision'],
    {
      generation: boundedInteger(1, Number.MAX_SAFE_INTEGER),
      instanceId: boundedId(),
      mounted: { type: 'boolean' },
      revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
    }
  )
  schemas[byKey.navigate.requestSchemaId] = closedObject(['instanceId', 'location', 'revision'], {
    instanceId: boundedId(),
    location: locationSchema(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  })
  schemas[byKey.navigate.resultSchemaId] = closedObject(['instanceId', 'navigated', 'revision'], {
    instanceId: boundedId(),
    navigated: { type: 'boolean' },
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  })
  schemas[byKey.setTheme.requestSchemaId] = closedObject(['instanceId', 'revision', 'theme'], {
    instanceId: boundedId(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER),
    theme: { type: 'string', enum: ['dark', 'light', 'system'], maxLength: 6 }
  })
  schemas[byKey.setTheme.resultSchemaId] = closedObject(['applied', 'instanceId', 'revision'], {
    applied: { type: 'boolean' },
    instanceId: boundedId(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  })
  schemas[byKey.setLocale.requestSchemaId] = closedObject(['instanceId', 'locale', 'revision'], {
    instanceId: boundedId(),
    locale: { type: 'string', enum: ['en', 'zh-CN'], maxLength: 8 },
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  })
  schemas[byKey.setLocale.resultSchemaId] = closedObject(['applied', 'instanceId', 'revision'], {
    applied: { type: 'boolean' },
    instanceId: boundedId(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  })
  schemas[byKey.dispose.requestSchemaId] = closedObject(['instanceId', 'revision'], {
    instanceId: boundedId(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  })
  schemas[byKey.dispose.resultSchemaId] = closedObject(
    ['disposed', 'instanceId', 'released', 'revision'],
    {
      disposed: { type: 'boolean' },
      instanceId: boundedId(),
      released: { type: 'boolean' },
      revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
    }
  )
  schemas[byKey.onHostIntent.requestSchemaId] = closedObject()

  const hostEventBase = {
    eventId: boundedId(),
    generation: boundedInteger(1, Number.MAX_SAFE_INTEGER),
    instanceId: boundedId(),
    revision: boundedInteger(0, Number.MAX_SAFE_INTEGER)
  }
  const hostEvent = (intent, extraRequired = [], extraProperties = {}) =>
    closedObject(
      ['entityIds', 'eventId', 'generation', 'instanceId', 'intent', 'revision', ...extraRequired],
      {
        ...hostEventBase,
        entityIds: hostEntityIdsSchema(),
        intent: { type: 'string', enum: [intent], maxLength: 32 },
        ...extraProperties
      }
    )
  const hostEventSchemas = [
    [
      'paperclip.shell.host-intent.terminal-pending.event.v1',
      'terminal.pending',
      ['launchGrantId', 'activationControlId'],
      { launchGrantId: boundedId(), activationControlId: boundedId() }
    ],
    [
      'paperclip.shell.host-intent.file-readonly.event.v1',
      'file.readonly',
      ['launchGrantId'],
      { launchGrantId: boundedId() }
    ],
    [
      'paperclip.shell.host-intent.review-open.event.v1',
      'review.open',
      ['launchGrantId'],
      { launchGrantId: boundedId() }
    ],
    ['paperclip.shell.host-intent.tab-focus.event.v1', 'tab.focus', [], {}],
    ['paperclip.shell.host-intent.notify.event.v1', 'notify', [], {}],
    ['paperclip.shell.host-intent.tab-state.event.v1', 'tab.state', [], {}]
  ]
  schemas[byKey.onHostIntent.eventSchemaId] = {
    oneOf: hostEventSchemas.map(([schemaId]) => schemaId)
  }
  for (const [schemaId, intent, extraRequired, extraProperties] of hostEventSchemas) {
    schemas[schemaId] = hostEvent(intent, extraRequired, extraProperties)
  }

  schemas[byKey.ackHostIntent.requestSchemaId] = closedObject(
    ['eventId', 'generation', 'instanceId', 'resultCode'],
    {
      eventId: boundedId(),
      generation: boundedInteger(1, Number.MAX_SAFE_INTEGER),
      instanceId: boundedId(),
      resultCode: {
        type: 'string',
        enum: ['handled', 'ignored', 'failed'],
        maxLength: 7
      }
    }
  )
  schemas[byKey.ackHostIntent.resultSchemaId] = closedObject(['acknowledged'], {
    acknowledged: { type: 'boolean' }
  })
  schemas[byKey.redeemLaunchGrant.requestSchemaId] = closedObject(
    ['expectedIntent', 'launchGrantId'],
    {
      expectedIntent: {
        type: 'string',
        enum: ['terminal.pending', 'file.readonly', 'review.open'],
        maxLength: 16
      },
      launchGrantId: boundedId()
    }
  )
  schemas[byKey.redeemLaunchGrant.resultSchemaId] = closedObject(
    ['resourceKind', 'resourceSessionId'],
    {
      resourceKind: {
        type: 'string',
        enum: ['terminal', 'file', 'review'],
        maxLength: 8
      },
      resourceSessionId: boundedId()
    }
  )
}

function canonicalSurfaceFixture(includeResources = true) {
  const shell = shellMethods()
  const resources = includeResources ? resourceMethods() : []
  const methods = [...shell, ...resources]
  const schemas = buildSurfaceSchemas(methods)
  setShellSchemas(schemas, shell)
  if (includeResources) {
    const byKey = Object.fromEntries(resources.map((entry) => [entry.key, entry]))
    const sessionOnly = (key) => {
      schemas[byKey[key].requestSchemaId] = closedObject(['resourceSessionId'], {
        resourceSessionId: boundedId()
      })
    }
    sessionOnly('onTerminalEvent')
    sessionOnly('getReviewDocument')
    sessionOnly('closeSession')
    schemas[byKey.writeTerminal.requestSchemaId] = closedObject(['resourceSessionId', 'data'], {
      resourceSessionId: boundedId(),
      data: boundedString(65536)
    })
    schemas[byKey.resizeTerminal.requestSchemaId] = closedObject(
      ['resourceSessionId', 'cols', 'rows'],
      {
        resourceSessionId: boundedId(),
        cols: boundedInteger(1, 1000),
        rows: boundedInteger(1, 1000)
      }
    )
    schemas[byKey.listFiles.requestSchemaId] = closedObject(['resourceSessionId'], {
      resourceSessionId: boundedId(),
      fileEntryId: boundedId(),
      cursor: boundedId(),
      limit: boundedInteger(1, 512)
    })
    schemas[byKey.readFileChunk.requestSchemaId] = closedObject(
      ['resourceSessionId', 'fileEntryId', 'offset', 'limit'],
      {
        resourceSessionId: boundedId(),
        fileEntryId: boundedId(),
        offset: boundedInteger(0, Number.MAX_SAFE_INTEGER),
        limit: boundedInteger(1, 1048576)
      }
    )
    const dataEventId = 'paperclip.resources.terminal-data.event.v1'
    const exitEventId = 'paperclip.resources.terminal-exit.event.v1'
    schemas[byKey.onTerminalEvent.eventSchemaId] = { oneOf: [dataEventId, exitEventId] }
    schemas[dataEventId] = closedObject(['resourceSessionId', 'eventSequence', 'type', 'data'], {
      resourceSessionId: boundedId(),
      eventSequence: boundedInteger(1, Number.MAX_SAFE_INTEGER),
      type: { type: 'string', enum: ['data'], maxLength: 4 },
      data: boundedString(262144)
    })
    schemas[exitEventId] = closedObject(
      ['resourceSessionId', 'eventSequence', 'type', 'exitCode', 'signal'],
      {
        resourceSessionId: boundedId(),
        eventSequence: boundedInteger(1, Number.MAX_SAFE_INTEGER),
        type: { type: 'string', enum: ['exit'], maxLength: 4 },
        exitCode: boundedInteger(-2147483648, 2147483647),
        signal: boundedString(32)
      }
    )
  }
  const globals = [
    {
      globalName: 'githavePaperclipShell',
      surfaceVersion: 2,
      paperclipWorld: 'forbidden',
      sessionBinding: {
        authority: 'main-grant-ledger',
        opaqueIdField: 'launchGrantId',
        requiredBindings: [
          'owner',
          'webContentsId',
          'tabId',
          'intent',
          'instanceId',
          'generation',
          'expiry'
        ]
      },
      methods: shell
    }
  ]
  if (includeResources) {
    globals.push({
      globalName: 'githavePaperclipResources',
      surfaceVersion: 1,
      paperclipWorld: 'forbidden',
      sessionBinding: {
        authority: 'main-resource-session-ledger',
        opaqueIdField: 'resourceSessionId',
        requiredBindings: [
          'owner',
          'webContentsId',
          'tabId',
          'intent',
          'instanceId',
          'generation',
          'expiry'
        ]
      },
      methods: resources
    })
  }
  return {
    schemaVersion: 1,
    protocolVersion: 1,
    surfacePhase: includeResources ? 'resources' : 'shell',
    globals,
    internalChannels: [
      {
        channel: 'githave-paperclip-activation:nonce',
        direction: 'main-to-preload',
        schemaId: 'paperclip.internal.activation-challenge.v1',
        private: true
      },
      {
        channel: 'githave-paperclip-activation:redeem',
        direction: 'preload-to-main',
        schemaId: 'paperclip.internal.activation-redeem.v1',
        private: true
      }
    ],
    schemas
  }
}

function canonicalCatalogFixture() {
  return {
    catalogVersion: 1,
    protocolVersion: 1,
    sourceTree: '43c60f4c1a0b1610070ce407addbed2482d9ee68',
    operations: [
      {
        operationId: 'closed.domain.action.v1',
        capabilityMethod: 'transport.request',
        requestSchemaId: 'closed.request.v1',
        responseSchemaId: 'closed.response.v1',
        eventSchemaId: null,
        mainTarget: { method: 'GET', pathTemplate: '/fixed/{entityId}' },
        idBindings: ['entityId'],
        actorScopes: ['closed-scope'],
        sideEffect: 'read_only',
        stream: 'none',
        maxRequestBytes: 4096,
        maxResponseBytes: 262144,
        maxFrameBytes: 0,
        timeoutMs: 5000,
        initialCreditBytes: 0,
        sourceAnchorId: 'locked-ui-and-server-anchor'
      }
    ],
    disabled: [
      {
        sourceAnchorId: 'disabled-ui-anchor',
        surface: 'ui-callsite',
        stableReason: 'disabled_by_embedded_policy'
      }
    ]
  }
}

function catalogCoverage(catalog) {
  const operation = catalog.operations[0]
  const shared = {
    operationId: operation.operationId,
    capabilityMethod: operation.capabilityMethod,
    requestSchemaId: operation.requestSchemaId,
    responseSchemaId: operation.responseSchemaId,
    eventSchemaId: operation.eventSchemaId,
    actorScopes: operation.actorScopes,
    sideEffect: operation.sideEffect,
    stream: operation.stream,
    maxRequestBytes: operation.maxRequestBytes,
    maxResponseBytes: operation.maxResponseBytes,
    maxFrameBytes: operation.maxFrameBytes,
    timeoutMs: operation.timeoutMs,
    initialCreditBytes: operation.initialCreditBytes,
    sourceAnchorId: operation.sourceAnchorId
  }
  return {
    sourceTree: catalog.sourceTree,
    uiCallsites: [{ ...shared }],
    serverRoutes: [
      {
        ...shared,
        method: operation.mainTarget.method,
        pathTemplate: operation.mainTarget.pathTemplate
      }
    ],
    disabled: structuredClone(catalog.disabled)
  }
}

function catalogValidationInput(catalog) {
  const coverage = catalogCoverage(catalog)
  return {
    sourceLock: {
      state: 'complete',
      commit: '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a',
      tree: catalog.sourceTree,
      operationCatalog: {
        catalogVersion: catalog.catalogVersion,
        canonicalDigest: digestCanonicalJson(catalog),
        coverageEvidenceDigest: digestCanonicalJson(coverage)
      }
    },
    coverage
  }
}

function mutated(value, mutate) {
  const copy = structuredClone(value)
  mutate(copy)
  return copy
}

test('Paperclip transport has no DOM, storage, URL, or renderer IPC command bus', () => {
  const portBoundarySources = [
    bridgeSource,
    protocolSource,
    runtimeSource,
    sessionSource,
    injectorSource
  ].join('\n')
  assert.doesNotMatch(portBoundarySources, /\b(?:window|globalThis)\.postMessage\s*\(/)
  assert.doesNotMatch(portBoundarySources, /\bCustomEvent\b/)
  assert.doesNotMatch(portBoundarySources, /\b(?:localStorage|sessionStorage|indexedDB)\b/)
  assert.doesNotMatch(portBoundarySources, /\blocation\.(?:hash|search)\b/)
  assert.doesNotMatch(
    [bridgeSource, protocolSource, runtimeSource, sessionSource].join('\n'),
    /\bPortEnvelope\b|\brouteId\b/
  )

  assert.doesNotMatch(bridgeSource, /ipcRenderer\.(?:invoke|send|sendSync|postMessage)\s*\(/)
  const paperclipPreloadWiring = preloadSource.slice(0, preloadSource.indexOf('const api ='))
  assert.equal((paperclipPreloadWiring.match(/ipcRenderer\.invoke\s*\(/g) || []).length, 1)
  assert.match(
    paperclipPreloadWiring,
    /ipcRenderer\.invoke\(\s*['"]githave-paperclip-activation:redeem['"]\s*,\s*input\s*\)/
  )
  assert.doesNotMatch(paperclipPreloadWiring, /ipcRenderer\.(?:send|sendSync|postMessage)\s*\(/)

  const paperclipHandlers = literalCalls('ipcMain', ['handle', 'on'])
    .filter(({ channel }) => channel.includes('paperclip'))
    .map(({ channel, method }) => `${method}:${channel}`)
  const declaredShellHandlers = new Set(
    shellMethods()
      .filter(
        ({ direction, invocation }) => direction === 'renderer-to-main' && invocation === 'invoke'
      )
      .map(({ channel }) => `handle:${channel}`)
  )
  const declaredResourceHandlers = new Set(
    resourceMethods()
      .filter(
        ({ direction, invocation }) => direction === 'renderer-to-main' && invocation === 'invoke'
      )
      .map(({ channel }) => `handle:${channel}`)
  )
  const declaredNativePresentationHandlers = new Set([
    'handle:githave-paperclip-native-view:set-presentation'
  ])
  assert.deepEqual(
    paperclipHandlers.filter(
      (entry) =>
        !declaredShellHandlers.has(entry) &&
        !declaredResourceHandlers.has(entry) &&
        !declaredNativePresentationHandlers.has(entry)
    ),
    ['handle:githave-paperclip-activation:redeem']
  )
  assert.equal(new Set(paperclipHandlers).size, paperclipHandlers.length)
  assert.equal((runtimeSource.match(/webContents\.postMessage\s*\(/g) || []).length, 1)
  assert.match(runtimeSource, /webContents\.postMessage\(\s*this\.#manifest\.bootstrapChannel/)
  assert.doesNotMatch(mainSource, /\.executeJavaScript\s*\(/)
})

test('activation channels remain literal, private, and absent from both exposed worlds', () => {
  assert.doesNotMatch(mainSource, /before-input-event/)
  assert.match(mainSource, /webContents\.send\(\s*['"]githave-paperclip-activation:nonce['"]/s)
  assert.match(mainSource, /ipcMain\.handle\(\s*['"]githave-paperclip-activation:redeem['"]/s)
  assert.match(
    bridgeSource,
    /ipcRenderer\.on\(ACTIVATION_NONCE_CHANNEL,\s*activationNonceListener\)/
  )
  assert.match(
    preloadSource,
    /ipcRenderer\.invoke\(\s*['"]githave-paperclip-activation:redeem['"]\s*,\s*input\s*\)/
  )

  const legacyApiStart = preloadSource.indexOf('const api =')
  const legacyApiEnd = preloadSource.indexOf("contextBridge.exposeInMainWorld('electron', api)")
  assert.ok(legacyApiStart >= 0 && legacyApiEnd > legacyApiStart)
  const legacyApiSource = preloadSource.slice(legacyApiStart, legacyApiEnd)
  assert.doesNotMatch(legacyApiSource, /githave-paperclip-activation:/)
  assert.equal(JSON.stringify(worldManifest).includes('githave-paperclip-activation:'), false)
  assert.equal(JSON.stringify(worldManifest).includes('activationControlId'), false)
})

test('Shell and resource Main World surfaces use one closed structural contract', () => {
  const futureGlobals = [
    ...preloadSource.matchAll(
      /contextBridge\.exposeInMainWorld\(\s*['"](githavePaperclipShell|githavePaperclipResources)['"]/g
    )
  ]
    .map((match) => match[1])
    .sort()

  const shellFixture = canonicalSurfaceFixture(false)
  const resourceFixture = canonicalSurfaceFixture(true)
  assert.doesNotThrow(() => validateFutureSurfaceContract(shellFixture))
  assert.doesNotThrow(() => validateFutureSurfaceContract(resourceFixture))

  const invalidFixtures = [
    mutated(resourceFixture, (value) => {
      value.extra = true
    }),
    mutated(resourceFixture, (value) => {
      value.schemaVersion = 2
    }),
    mutated(resourceFixture, (value) => {
      value.schemas['paperclip.resources.read-file-chunk.request.v1'].additionalProperties = true
    }),
    mutated(resourceFixture, (value) => {
      value.globals[1].methods[0].direction = 'renderer-selected'
    }),
    mutated(resourceFixture, (value) => {
      value.globals[1].methods[0].requestSchemaId = 'missing.schema.v1'
    }),
    mutated(resourceFixture, (value) => {
      value.globals[1].sessionBinding.requiredBindings = ['owner']
    }),
    mutated(resourceFixture, (value) => {
      const schema = value.schemas['paperclip.resources.read-file-chunk.request.v1']
      schema.required.push('path')
      schema.properties.path = boundedString(1024)
    }),
    mutated(resourceFixture, (value) => {
      value.globals[1].methods[0].channel = 'githave-paperclip-resource:anything'
    }),
    mutated(resourceFixture, (value) => {
      value.globals[1].methods.push({ ...value.globals[1].methods[0], key: 'runAnything' })
    }),
    mutated(resourceFixture, (value) => {
      value.schemas['paperclip.resources.on-terminal-event.request.v1'].required = []
    }),
    mutated(resourceFixture, (value) => {
      value.schemas['paperclip.resources.read-file-chunk.request.v1'].required = [
        'resourceSessionId',
        'fileEntryId'
      ]
    })
  ]
  for (const invalid of invalidFixtures) {
    assert.throws(() => validateFutureSurfaceContract(invalid))
  }

  assert.equal(
    fs.existsSync(surfaceManifestPath),
    true,
    'missing config/paperclip-surface-capabilities.json'
  )

  const surfaceManifest = JSON.parse(fs.readFileSync(surfaceManifestPath, 'utf8'))
  assert.doesNotThrow(() => validateFutureSurfaceContract(surfaceManifest))
  assert.deepEqual(surfaceManifest, resourceFixture)
  const declaredGlobals = surfaceManifest.globals.map((entry) => entry.globalName).sort()
  assert.equal(
    futureGlobals.every((entry) => declaredGlobals.includes(entry)),
    true
  )
})

test('future transport catalog requires exact entries, complete lock identity, and bidirectional coverage', async () => {
  const catalog = canonicalCatalogFixture()
  const validationInput = catalogValidationInput(catalog)
  assert.doesNotThrow(() => validateOperationCatalogContract(catalog, validationInput))

  const invalidCatalogs = [
    mutated(catalog, (value) => {
      value.extra = true
    }),
    mutated(catalog, (value) => {
      value.protocolVersion = 2
    }),
    mutated(catalog, (value) => {
      value.operations[0].routeId = 'forbidden'
    }),
    mutated(catalog, (value) => {
      value.operations[0].capabilityMethod = 'transport.any'
    }),
    mutated(catalog, (value) => {
      value.operations[0].mainTarget.url = 'https://example.invalid'
    }),
    mutated(catalog, (value) => {
      value.operations[0].operationId = 'closed.*'
    }),
    mutated(catalog, (value) => {
      value.operations[0].sideEffect = 'arbitrary'
    }),
    mutated(catalog, (value) => {
      value.operations[0].stream = 'anything'
    }),
    mutated(catalog, (value) => {
      value.operations[0].maxResponseBytes = 0
    }),
    mutated(catalog, (value) => {
      value.disabled[0].stableReason = 'free form reason'
    }),
    mutated(catalog, (value) => {
      value.disabled[0].extra = true
    })
  ]
  for (const invalid of invalidCatalogs) {
    assert.throws(() => validateOperationCatalogContract(invalid, catalogValidationInput(invalid)))
  }

  const invalidInputs = [
    {},
    mutated(validationInput, (value) => {
      value.sourceLock.state = 'patching'
    }),
    mutated(validationInput, (value) => {
      value.sourceLock.operationCatalog.canonicalDigest = '0'.repeat(64)
    }),
    mutated(validationInput, (value) => {
      value.coverage.uiCallsites = []
    }),
    mutated(validationInput, (value) => {
      value.coverage.serverRoutes = []
    }),
    mutated(validationInput, (value) => {
      value.coverage.serverRoutes[0].pathTemplate = '/wrong/{entityId}'
    }),
    mutated(validationInput, (value) => {
      value.coverage.uiCallsites.push(structuredClone(value.coverage.uiCallsites[0]))
    }),
    mutated(validationInput, (value) => {
      value.coverage.disabled = []
    })
  ]
  for (const invalid of invalidInputs) {
    assert.throws(() => validateOperationCatalogContract(catalog, invalid))
  }

  assert.ok(fs.existsSync(operationCatalogPath), 'current operation catalog is required')
  assert.equal(fs.existsSync(sourceLockPath), true, 'catalog requires a source lock')
  const actualCatalog = JSON.parse(fs.readFileSync(operationCatalogPath, 'utf8'))
  const sourceLock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  const prior = JSON.parse(fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-22.json'), 'utf8'
  ))
  assert.equal(prior.state, 'complete')
  assert.notEqual(prior.operationCatalog.canonicalSha256, sourceLock.operationCatalog.canonicalSha256)
  assert.notEqual(prior.operationSchemaRegistry.canonicalSha256, sourceLock.operationSchemaRegistry.canonicalSha256)
  assert.equal(sourceLock.state, 'complete')
  assert.equal(sourceLock.source.tree, actualCatalog.sourceTree)
  const registryPath = path.join(repositoryRoot, sourceLock.operationSchemaRegistry.path)
  assert.equal(fs.existsSync(registryPath), true, 'catalog requires the locked schema registry')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  const anchorManifestPath = path.join(repositoryRoot, sourceLock.anchorManifest.path)
  assert.equal(
    fs.existsSync(anchorManifestPath),
    true,
    'catalog requires the locked anchor manifest'
  )
  const report = await validateLockedOperationAuthority({
    anchorManifestPath,
    catalog: actualCatalog,
    expectedCatalogDigest: sourceLock.operationCatalog.canonicalSha256,
    expectedRegistryDigest: sourceLock.operationSchemaRegistry.canonicalSha256,
    patchPaths: sourceLock.patches.map(({ file }) => path.join(repositoryRoot, file)),
    registry,
    sourceRoot: path.join(repositoryRoot, 'vendor/paperclip/upstream')
  })
  assert.equal(report.catalogVersion, sourceLock.operationCatalog.catalogVersion)
  assert.equal(report.callsiteCount, actualCatalog.operations.length)
  assert.equal(report.operationCount, actualCatalog.operations.length)
  assert.equal(report.handlerCount, actualCatalog.operations.length)
  assert.equal(report.canonicalCatalogDigest, sourceLock.operationCatalog.canonicalSha256)
  assert.equal(report.canonicalRegistryDigest, sourceLock.operationSchemaRegistry.canonicalSha256)
  assert.equal(report.coverageEvidenceDigest, sourceLock.operationCatalog.coverageEvidenceDigest)
})

test('unknown UI code stays disabled and isolated world is not described as a plugin sandbox', () => {
  assert.equal(worldManifest.unknownUiPlugins, false)
  assert.equal(worldManifest.dynamicScript, false)
  assert.equal(worldManifest.bundle.runtimeScriptLoading, false)
  assert.doesNotMatch(
    [bridgeSource, runtimeSource, sessionSource, injectorSource].join('\n'),
    /(?:shared DOM.{0,80}sandbox|sandbox.{0,80}shared DOM)/i
  )
})

test('all preload BrowserWindows disable remote and retain isolated renderer preferences', () => {
  assert.doesNotMatch(mainSource, /@electron\/remote|\bremoteMain\b/)
  assert.doesNotMatch(mainSource, /enableRemoteModule\s*:\s*true/)

  const browserWindows = []
  walk(mainAst, (node) => {
    if (
      node.type === 'NewExpression' &&
      node.callee?.type === 'Identifier' &&
      node.callee.name === 'BrowserWindow'
    )
      browserWindows.push(node)
  })
  assert.ok(browserWindows.length >= 2)
  for (const browserWindow of browserWindows) {
    const options = browserWindow.arguments[0]
    const webPreferences = objectProperty(options, 'webPreferences')
    assert.ok(webPreferences, 'BrowserWindow must declare webPreferences')
    assert.equal(objectProperty(webPreferences, 'contextIsolation')?.value, true)
    assert.equal(objectProperty(webPreferences, 'nodeIntegration')?.value, false)
    assert.notEqual(objectProperty(webPreferences, 'enableRemoteModule')?.value, true)
  }
})

test('all window entry points use one policy and never load a caller URL', () => {
  const policyImports = mainAst.body.filter(
    (node) =>
      node.type === 'ImportDeclaration' && node.source.value === './security/windowPolicy.js'
  )
  assert.equal(policyImports.length, 1)

  const configureSource = functionSource('configureWindowNavigation')
  assert.match(configureSource, /webContents\.on\(\s*['"]will-navigate['"]/)
  assert.match(configureSource, /classifyNavigation\s*\(/)
  assert.match(configureSource, /webContents\.setWindowOpenHandler\s*\(/)
  assert.match(configureSource, /classifyWindowOpen\s*\(/)
  assert.match(configureSource, /shell\.openExternal\s*\(/)

  let configureCalls = 0
  walk(mainAst, (node) => {
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'Identifier' &&
      node.callee.name === 'configureWindowNavigation'
    )
      configureCalls += 1
  })
  assert.equal(configureCalls, 3)

  const openWindowHandlers = literalCalls('ipcMain', ['on']).filter(
    ({ channel }) => channel === 'open-new-window' || channel === 'open-new-window-ide'
  )
  assert.equal(openWindowHandlers.length, 2)
  const ordinaryHandler = openWindowHandlers.find(({ channel }) => channel === 'open-new-window')
  const ideHandler = openWindowHandlers.find(({ channel }) => channel === 'open-new-window-ide')
  const ordinarySource = mainSource.slice(ordinaryHandler.node.start, ordinaryHandler.node.end)
  const ideSource = mainSource.slice(ideHandler.node.start, ideHandler.node.end)
  assert.doesNotMatch(ordinarySource, /new BrowserWindow|\.loadURL\s*\(/)
  assert.match(ordinarySource, /classifyWindowOpen\s*\(/)
  assert.match(ordinarySource, /shell\.openExternal\s*\(/)
  assert.match(ideSource, /buildInternalIdeLocation\s*\(/)
  assert.match(ideSource, /new BrowserWindow/)
  assert.match(ideSource, /configureWindowNavigation\s*\(/)
  assert.doesNotMatch(ideSource, /\.loadURL\(\s*url\b|url\.includes\s*\(|url\.substring\s*\(/)
})
