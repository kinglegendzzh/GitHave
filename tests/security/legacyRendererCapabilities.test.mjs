import assert from 'node:assert/strict'
import hostFs from 'node:fs'
import hostPath from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { STARTUP_CHANNELS } from '../../src/main/startup/startupProtocol.js'

const repositoryRoot = hostPath.resolve(pathname(fileURLToPath(import.meta.url)), '../..')
const preloadRoot = hostPath.join(repositoryRoot, 'src/preload')
const preloadEntryPath = hostPath.join(preloadRoot, 'index.js')
const rendererRoot = hostPath.join(repositoryRoot, 'src/renderer/src')
const mainPath = hostPath.join(repositoryRoot, 'src/main/index.js')
const worldManifestPath = hostPath.join(repositoryRoot, 'config/paperclip-world-capabilities.json')
const inventoryPath = hostPath.join(repositoryRoot, 'config/renderer-capabilities.json')
const rendererExtensions = new Set(['.cjs', '.js', '.jsx', '.mjs', '.ts', '.tsx', '.vue'])
const riskDomainOrder = [
  'general',
  'file',
  'config-secret',
  'service-process',
  'terminal-git-command',
  'proxy-network',
  'package-archive',
  'update-window'
]

function pathname(value) {
  return hostPath.dirname(value)
}

function relativePath(value) {
  return hostPath.relative(repositoryRoot, value).split(hostPath.sep).join('/')
}

function listFiles(root, predicate) {
  const output = []
  const visit = (directory) => {
    const entries = hostFs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const absolutePath = hostPath.join(directory, entry.name)
      if (entry.isDirectory()) visit(absolutePath)
      else if (entry.isFile() && predicate(absolutePath)) output.push(absolutePath)
    }
  }
  visit(root)
  return output
}

function valueKind(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function schemaIdForChannel(channel) {
  if (channel === 'githave-project-memory:preview') return 'githave.project-memory.preview.v1'
  if (channel === 'paperclip-world:bootstrap') return 'paperclip.world.bootstrap.v1'
  if (channel === 'githave-paperclip-activation:nonce') {
    return 'paperclip.activation.challenge.v1'
  }
  if (channel === 'githave-paperclip-activation:redeem') {
    return 'paperclip.activation.redeem.v1'
  }
  return 'legacy.unvalidated'
}

function scopeForChannel(channel) {
  if (channel.startsWith('githave-startup:')) return 'startup-window'
  return channel === 'paperclip-world:bootstrap' ||
    channel.startsWith('githave-paperclip-activation:')
    ? 'paperclip-private-preload'
    : 'legacy-main-world'
}

function riskDomainsFor(...values) {
  const corpus = values.flat().join(' ').toLowerCase()
  if (corpus.includes('dynamic:*')) return [...riskDomainOrder]
  const domains = new Set()
  if (corpus.includes('githave-project-memory:preview')) domains.add('file')
  if (/file|path|director|folder|resource|image|document|stat|home|tmp|\bfs\b|item/.test(corpus)) {
    domains.add('file')
  }
  if (/token|config|protocol|locale|auth|secret|\benv\b/.test(corpus)) {
    domains.add('config-secret')
  }
  if (/start|stop|health|model|dependenc|install|service|process|ollama|python|pandoc|brew|\bapp\b|bot|fm|log/.test(corpus)) {
    domains.add('service-process')
  }
  if (/terminal|\bgit\b|command|shell|ollama|python|pandoc|brew/.test(corpus)) {
    domains.add('terminal-git-command')
  }
  if (/proxy|network|speed/.test(corpus)) domains.add('proxy-network')
  if (/zip|tar|archive|package/.test(corpus)) domains.add('package-archive')
  if (/update|download|window|zoom|message|locale/.test(corpus)) {
    domains.add('update-window')
  }
  if (domains.size === 0) domains.add('general')
  return riskDomainOrder.filter((domain) => domains.has(domain))
}

function createPreloadComposition() {
  const exposures = []
  const protocolListeners = []
  const probeCalls = new Map()
  const compositionCalls = []
  let activeProbe = null

  function recordIpc(method, channel) {
    const normalizedChannel = activeProbe?.key === 'invoke' && channel === '__inventory_dynamic__'
      ? 'dynamic:*'
      : channel
    const fact = { channel: normalizedChannel, method }
    if (activeProbe === null) compositionCalls.push(fact)
    else {
      const probeId = `${activeProbe.globalName}:${activeProbe.key}`
      const facts = probeCalls.get(probeId) || []
      facts.push(fact)
      probeCalls.set(probeId, facts)
    }
  }

  const ipcResult = Object.freeze({
    exists: false,
    hasDb: false,
    hasFullIndex: false,
    indexing: false,
    moduleAnalyzing: false,
    success: true
  })
  const ipcRenderer = Object.freeze({
    invoke(channel) {
      recordIpc('invoke', channel)
      return Promise.resolve(ipcResult)
    },
    on(channel, listener) {
      recordIpc('on', channel)
      if (channel === 'protocol-url') protocolListeners.push(listener)
      return ipcRenderer
    },
    once(channel) {
      recordIpc('once', channel)
      return ipcRenderer
    },
    postMessage(channel) {
      recordIpc('postMessage', channel)
    },
    removeAllListeners() {
      return ipcRenderer
    },
    removeListener() {
      return ipcRenderer
    },
    send(channel) {
      recordIpc('send', channel)
    },
    sendSync(channel) {
      recordIpc('sendSync', channel)
      return undefined
    }
  })
  const contextBridge = Object.freeze({
    exposeInIsolatedWorld() {
      throw new Error('isolated-world exposure must wait for a transferred bootstrap port')
    },
    exposeInMainWorld(globalName, api) {
      exposures.push({ api, globalName })
    }
  })
  const mockStats = Object.freeze({
    isDirectory: () => false,
    isFile: () => true,
    size: 11 * 1024 * 1024
  })
  const mockFs = Object.freeze({
    promises: Object.freeze({
      readFile: async () => Buffer.from('inventory'),
      stat: async () => mockStats
    }),
    readFileSync(filePath, encoding) {
      const resolved = hostPath.resolve(String(filePath))
      if (resolved !== worldManifestPath || encoding !== 'utf8') {
        throw new Error(`unexpected preload fs read: ${resolved}`)
      }
      return hostFs.readFileSync(resolved, encoding)
    },
    statSync: () => mockStats
  })
  const mockPath = Object.freeze({
    basename: hostPath.basename,
    dirname: hostPath.dirname,
    extname: hostPath.extname,
    isAbsolute: hostPath.isAbsolute,
    join: hostPath.join,
    normalize: hostPath.normalize,
    relative: hostPath.relative,
    resolve: hostPath.resolve,
    sep: hostPath.sep
  })
  const mockOs = Object.freeze({
    homedir: () => '/inventory/home',
    tmpdir: () => '/inventory/tmp'
  })
  const electron = Object.freeze({
    contextBridge,
    ipcRenderer,
    shell: Object.freeze({
      openExternal: async () => undefined,
      openPath: async () => '',
      showItemInFolder: () => undefined
    }),
    webUtils: Object.freeze({ getPathForFile: () => '/inventory/file' })
  })
  const quietConsole = Object.freeze({
    debug: () => undefined,
    error: () => undefined,
    info: () => undefined,
    log: () => undefined,
    warn: () => undefined
  })
  const context = vm.createContext({
    Buffer,
    URL,
    structuredClone,
    clearInterval,
    clearTimeout,
    console: quietConsole,
    document: Object.freeze({
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }),
    navigator: Object.freeze({ userActivation: Object.freeze({ isActive: false }) }),
    process: Object.freeze({ env: Object.freeze({}), platform: 'darwin' }),
    setInterval,
    setTimeout
  })
  const moduleCache = new Map()

  function loadJson(filePath) {
    const source = hostFs.readFileSync(filePath, 'utf8')
    return vm.runInContext(`JSON.parse(${JSON.stringify(source)})`, context)
  }

  function resolveLocalModule(specifier, parentPath) {
    const unresolved = hostPath.resolve(hostPath.dirname(parentPath), specifier)
    for (const candidate of [unresolved, `${unresolved}.js`, `${unresolved}.json`]) {
      if (hostFs.existsSync(candidate) && hostFs.statSync(candidate).isFile()) return candidate
    }
    throw new Error(`unresolved preload module: ${specifier}`)
  }

  function loadModule(filePath) {
    if (filePath.endsWith('.json')) return loadJson(filePath)
    if (moduleCache.has(filePath)) return moduleCache.get(filePath).exports
    const module = { exports: {} }
    moduleCache.set(filePath, module)
    let source = hostFs.readFileSync(filePath, 'utf8')
    if (filePath === hostPath.join(preloadRoot, 'startup.js')) {
      // Run the separate startup entry against the same isolated Electron stub.
      source = source.replace(
        /^import \{ contextBridge, ipcRenderer \} from 'electron'$/m,
        "const { contextBridge, ipcRenderer } = require('electron')"
      )
    }
    const localRequire = (specifier) => {
      if (specifier === 'electron') return electron
      if (specifier === 'fs' || specifier === 'node:fs') return mockFs
      if (specifier === 'os' || specifier === 'node:os') return mockOs
      if (specifier === 'path' || specifier === 'node:path') return mockPath
      if (specifier === 'node:crypto') return { randomUUID: () => 'inventory-random-id' }
      if (specifier.startsWith('.')) return loadModule(resolveLocalModule(specifier, filePath))
      throw new Error(`unexpected preload dependency: ${specifier}`)
    }
    const wrapper = vm.runInContext(
      `(function (require, module, exports, __filename, __dirname) {\n${source}\n})`,
      context,
      { filename: filePath }
    )
    wrapper(localRequire, module, module.exports, filePath, hostPath.dirname(filePath))
    return module.exports
  }

  loadModule(preloadEntryPath)
  loadModule(hostPath.join(preloadRoot, 'startup.js'))

  async function probe() {
    assert.equal(protocolListeners.length, 1, 'protocol must be bound once before Vue mounts')
    const identity = { repoId: 'inventory', graphId: 'graph', revision: 1 }
    const graph = {
      ...identity,
      schemaVersion: 2,
      executionMode: 'manual',
      nodes: [],
      edges: [],
      viewport: {}
    }
    const samples = new Map([
      ['githaveProjectMemory:preview', { repoId: identity.repoId }],
      ['githaveAgentGraphs:get', { repoId: identity.repoId }],
      ['githaveAgentGraphs:save', graph],
      ['githaveAgentGraphs:exportPlanPackage', graph],
      ['githaveAgentGraphs:importPlanPackage', { identity, manifest: {}, files: {} }],
      ['githaveAgentGraphs:importWayfinderTickets', { identity, toolId: 'codex', tickets: [{}] }],
      ['githaveAgentGraphs:run', { graphId: identity.graphId, revision: 1 }],
      [
        'githaveAgentWorkflows:createTask',
        {
          repoId: identity.repoId,
          toolId: 'codex',
          title: 'Sample',
          description: 'Sample',
          contextMode: 'repository'
        }
      ],
      [
        'githaveAgentToolchains:mutate',
        {
          toolId: 'codex',
          action: 'verify',
          channelId: 'stable',
          confirmation: null
        }
      ],
      ['githaveAgentToolchains:readCcSwitch', { resource: 'overview', app: null }],
      [
        'githaveAgentToolchains:mutateCcSwitch',
        {
          action: 'snapshot.create',
          id: null,
          app: null,
          enabled: null,
          confirmation: null
        }
      ]
    ])
    for (const exposure of exposures) {
      for (const key of Object.keys(exposure.api).sort()) {
        const value = exposure.api[key]
        if (typeof value !== 'function') continue
        activeProbe = { globalName: exposure.globalName, key }
        const callback = () => undefined
        const id = `${exposure.globalName}:${key}`
        const args = samples.has(id)
          ? [samples.get(id)]
          : key === 'invoke'
          ? ['__inventory_dynamic__']
          : /^(?:on|once)/.test(key)
            ? [callback, callback, callback, callback]
            : key === 'getFileStatsBatch'
              ? [[]]
              : ['inventory', {}, callback, 1]
        try {
          await Promise.resolve(Reflect.apply(value, undefined, args))
        } catch {
          // A probe only records fixed IPC selection; result-specific behavior is outside inventory.
        } finally {
          activeProbe = null
        }
        if (samples.has(id)) assert.equal(probeCalls.get(id)?.length, 1, id)
        if (
          exposure.globalName === 'electron' &&
          ['onProtocolUrl', 'onceProtocolUrl'].includes(key)
        ) {
          const received = []
          const unsubscribe = value((payload) => received.push(payload.route))
          protocolListeners[0]({}, { route: 'login' })
          protocolListeners[0]({}, { route: 'login' })
          assert.deepEqual(received, key === 'onceProtocolUrl' ? ['login'] : ['login', 'login'])
          unsubscribe?.()
          const binding = compositionCalls.find(
            ({ channel, method }) => channel === 'protocol-url' && method === 'on'
          )
          assert.ok(binding, 'public protocol subscribers must use the pre-mounted listener')
          probeCalls.set(`${exposure.globalName}:${key}`, [
            ...(probeCalls.get(`${exposure.globalName}:${key}`) || []),
            binding
          ])
        }
      }
    }
  }

  return { compositionCalls, exposures, probe, probeCalls }
}

function extractPreloadChannels(preloadFiles, worldManifest) {
  const grouped = new Map()
  for (const filePath of preloadFiles) {
    const source = hostFs.readFileSync(filePath, 'utf8')
    const constants = new Map()
    for (const match of source.matchAll(/^\s*(\w+): '(githave-agent-[^']+)'/gm)) {
      constants.set('CHANNELS.' + match[1], match[2])
    }
    for (const match of source.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*(['"])([^'"\r\n]+)\2/g)) {
      constants.set(match[1], match[3])
    }
    const callPattern = /ipcRenderer\.(invoke|on|once|send)\s*\(\s*([^,\r\n)]+)/g
    for (const match of source.matchAll(callPattern)) {
      const method = match[1]
      const token = match[2].trim()
      let channel = null
      const literal = token.match(/^(['"])([^'"]+)\1/)
      if (literal) channel = literal[2]
      else if (token === 'manifest.bootstrapChannel') channel = worldManifest.bootstrapChannel
      else if (token === 'channel') {
        const prefix = source.slice(Math.max(0, match.index - 600), match.index)
        const localMatches = [...prefix.matchAll(/\bconst\s+channel\s*=\s*(['"])([^'"]+)\1/g)]
        channel = localMatches.at(-1)?.[2] || 'dynamic:*'
      } else if (constants.has(token)) channel = constants.get(token)
      else channel = 'dynamic:*'

      const fact = grouped.get(channel) || {
        channel,
        methods: new Set(),
        sources: new Set()
      }
      fact.methods.add(method)
      fact.sources.add(relativePath(filePath))
      grouped.set(channel, fact)
    }
  }
  return [...grouped.values()].map((fact) => {
    const methods = [...fact.methods].sort()
    const directions = [...new Set(methods.map((method) =>
      method === 'invoke' || method === 'send' ? 'preload-to-main' : 'main-to-preload'
    ))].sort()
    return {
      channel: fact.channel,
      directions,
      methods,
      paperclipWorld: 'forbidden',
      riskDomains: riskDomainsFor(fact.channel),
      schemaId: schemaIdForChannel(fact.channel),
      scope: scopeForChannel(fact.channel),
      sources: [...fact.sources].sort()
    }
  }).sort((left, right) => left.channel.localeCompare(right.channel))
}

function extractMainChannels() {
  const source = hostFs.readFileSync(mainPath, 'utf8')
  const calls = []
  const patterns = []
  const callPattern = /ipcMain\.(handle|on)\s*\(\s*/g
  for (const match of source.matchAll(callPattern)) {
    const registration = match[1]
    const suffix = source.slice(match.index + match[0].length)
    const literal = suffix.match(/^(['"])([^'"]+)\1/)
    if (literal) calls.push({ channel: literal[2], registration })
    else {
      const expression = suffix.split(/[,)\r\n]/, 1)[0].trim()
      if (
        expression === 'channel' &&
        /const channel = STARTUP_CHANNELS\.RETRY\s+[^{}]*$/u.test(
          source.slice(match.index - 250, match.index)
        )
      ) {
        calls.push({ channel: STARTUP_CHANNELS.RETRY, registration })
      } else {
        patterns.push({ expression, registration, source: relativePath(mainPath) })
      }
    }
  }
  const grouped = new Map()
  for (const call of calls) {
    const id = `${call.registration}:${call.channel}`
    grouped.set(id, { ...call, source: relativePath(mainPath) })
  }
  const memoryPath = hostPath.join(repositoryRoot, 'src/main/agentWorkflows/ProjectMemory.js')
  for (const moduleName of ['AgentWorkflow', 'AgentGraph', 'AgentToolchain']) {
    const dir = moduleName[0].toLowerCase() + moduleName.slice(1) + 's'
    const file = hostPath.join(repositoryRoot, 'src/main', dir, moduleName + 'Ipc.js')
    const moduleSource = hostFs.readFileSync(file, 'utf8')
    assert.ok(source.includes('register' + moduleName + 'Ipc({'))
    const values = new Map(
      [...moduleSource.matchAll(/^\s*(\w+): '(githave-agent-[^']+)'/gm)].map(([, key, channel]) => [
        key,
        channel
      ])
    )
    for (const [, key] of moduleSource.matchAll(/ipcMain\.handle\(\w+\.(\w+),/g)) {
      const channel = values.get(key)
      assert.ok(channel && !grouped.has('handle:' + channel), key)
      grouped.set('handle:' + channel, {
        channel,
        registration: 'handle',
        source: relativePath(file)
      })
    }
  }
  const memory = hostFs.readFileSync(memoryPath, 'utf8')
  const memoryChannel = memory.match(/const CHANNEL = '([^']+)'/)?.[1]
  assert.equal(memoryChannel, 'githave-project-memory:preview')
  assert.match(source, /registerProjectMemoryIpc\(\{/)
  assert.match(memory, /ipcMain\.handle\(CHANNEL,/)
  grouped.set('handle:' + memoryChannel, {
    channel: memoryChannel,
    registration: 'handle',
    source: relativePath(memoryPath)
  })
  return {
    mainChannelPatterns: patterns.sort((left, right) =>
      `${left.registration}:${left.expression}`.localeCompare(`${right.registration}:${right.expression}`)
    ),
    mainChannels: [...grouped.values()]
      .map(({ channel, registration, source }) => ({
      channel,
      paperclipWorld: 'forbidden',
      registration,
      riskDomains: riskDomainsFor(channel),
      schemaId: schemaIdForChannel(channel),
      scope: scopeForChannel(channel),
        source
    })).sort((left, right) =>
      `${left.channel}:${left.registration}`.localeCompare(`${right.channel}:${right.registration}`)
    )
  }
}

function extractRendererConsumers(globalNames) {
  const consumers = new Map(globalNames.map((globalName) => [globalName, new Map()]))
  const unresolved = new Map()
  const rendererFiles = listFiles(rendererRoot, (filePath) => rendererExtensions.has(hostPath.extname(filePath)))

  function recordUsage(globalName, key, relative) {
    const byKey = consumers.get(globalName)
    if (!byKey) return
    const files = byKey.get(key) || new Set()
    files.add(relative)
    byKey.set(key, files)
  }

  function recordUnresolved(globalName, relative) {
    if (!consumers.has(globalName)) return
    const id = `${globalName}:dynamic:*`
    const fact = unresolved.get(id) || {
      consumers: new Set(),
      globalName,
      key: 'dynamic:*'
    }
    fact.consumers.add(relative)
    unresolved.set(id, fact)
  }

  function parseDestructuring(body, globalName, relative) {
    for (const rawEntry of body.split(',')) {
      const entry = rawEntry.trim()
      if (entry.length === 0) continue
      if (entry.startsWith('...')) {
        recordUnresolved(globalName, relative)
        continue
      }
      const withoutDefault = entry.split('=', 1)[0].trim()
      const computedLiteral = withoutDefault.match(/^\[\s*['"]([^'"]+)['"]\s*\](?:\s*:.*)?$/)
      if (computedLiteral) {
        recordUsage(globalName, computedLiteral[1], relative)
        continue
      }
      if (withoutDefault.startsWith('[')) {
        recordUnresolved(globalName, relative)
        continue
      }
      const property = withoutDefault.match(/^([A-Za-z_$][\w$]*|['"][^'"]+['"])(?:\s*:.*)?$/)
      if (!property) {
        recordUnresolved(globalName, relative)
        continue
      }
      recordUsage(globalName, property[1].replace(/^['"]|['"]$/g, ''), relative)
    }
  }

  for (const filePath of rendererFiles) {
    const source = hostFs.readFileSync(filePath, 'utf8')
    const relative = relativePath(filePath)
    const usages = []
    for (const match of source.matchAll(
      /\bwindow\s*\.\s*([A-Za-z_$][\w$]*)\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/g
    )) usages.push({ globalName: match[1], key: match[2] })
    for (const match of source.matchAll(
      /\bwindow\s*\.\s*([A-Za-z_$][\w$]*)\s*\[\s*['"]([^'"]+)['"]\s*\]/g
    )) usages.push({ globalName: match[1], key: match[2] })
    for (const match of source.matchAll(
      /\bwindow\s*\[\s*['"]([^'"]+)['"]\s*\]\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/g
    )) usages.push({ globalName: match[1], key: match[2] })
    for (const match of source.matchAll(
      /\bwindow\s*\[\s*['"]([^'"]+)['"]\s*\]\s*\[\s*['"]([^'"]+)['"]\s*\]/g
    )) usages.push({ globalName: match[1], key: match[2] })

    const aliases = new Map()
    for (const match of source.matchAll(
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*window\s*\.\s*([A-Za-z_$][\w$]*)(?!\s*(?:\?\.|\.|\[))/g
    )) {
      if (consumers.has(match[2])) aliases.set(match[1], match[2])
    }
    for (const match of source.matchAll(
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*window\s*\[\s*['"]([^'"]+)['"]\s*\](?!\s*(?:\?\.|\.|\[))/g
    )) {
      if (consumers.has(match[2])) aliases.set(match[1], match[2])
    }
    let discoveredAlias = true
    while (discoveredAlias) {
      discoveredAlias = false
      for (const match of source.matchAll(
        /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*(?:;|\r?\n|$)/g
      )) {
        const globalName = aliases.get(match[2])
        if (globalName && !aliases.has(match[1])) {
          aliases.set(match[1], globalName)
          discoveredAlias = true
        }
      }
    }

    for (const [alias, globalName] of aliases) {
      const escapedAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      for (const match of source.matchAll(new RegExp(
        `\\b${escapedAlias}\\s*(?:\\?\\.|\\.)\\s*([A-Za-z_$][\\w$]*)`,
        'g'
      ))) usages.push({ globalName, key: match[1] })
      for (const match of source.matchAll(new RegExp(
        `\\b${escapedAlias}\\s*\\[\\s*['"]([^'"]+)['"]\\s*\\]`,
        'g'
      ))) usages.push({ globalName, key: match[1] })
      for (const match of source.matchAll(new RegExp(
        `\\b${escapedAlias}\\s*\\[\\s*([^'"\\]\\r\\n][^\\]\\r\\n]*)\\s*\\]`,
        'g'
      ))) {
        if (match[1].trim().length > 0) recordUnresolved(globalName, relative)
      }
      for (const match of source.matchAll(new RegExp(
        `\\b(?:const|let|var)\\s*\\{([^{}]*)\\}\\s*=\\s*${escapedAlias}\\b`,
        'g'
      ))) parseDestructuring(match[1], globalName, relative)
    }

    for (const match of source.matchAll(
      /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*window\s*\.\s*([A-Za-z_$][\w$]*)\b/g
    )) parseDestructuring(match[1], match[2], relative)
    for (const match of source.matchAll(
      /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*window\s*\[\s*['"]([^'"]+)['"]\s*\]/g
    )) parseDestructuring(match[1], match[2], relative)

    for (const usage of usages) {
      recordUsage(usage.globalName, usage.key, relative)
    }
  }
  return {
    consumers,
    unresolved: [...unresolved.values()].map((fact) => ({
      consumers: [...fact.consumers].sort(),
      globalName: fact.globalName,
      key: fact.key
    })).sort((left, right) =>
      `${left.globalName}:${left.key}`.localeCompare(`${right.globalName}:${right.key}`)
    )
  }
}

async function buildExpectedInventory() {
  const composition = createPreloadComposition()
  await composition.probe()
  const exposureNames = composition.exposures.map(({ globalName }) => globalName)
  assert.equal(new Set(exposureNames).size, exposureNames.length, 'duplicate Main World global exposure')
  assert.ok(exposureNames.length > 0, 'preload composition exposed no Main World globals')

  const extractedConsumers = extractRendererConsumers(exposureNames)
  const consumers = extractedConsumers.consumers
  const unresolvedRendererReferences = [...extractedConsumers.unresolved]
  const mainWorldGlobals = composition.exposures.map(({ api, globalName }) => {
    const actualKeys = new Set(Object.keys(api))
    const unknownConsumerKeys = [...(consumers.get(globalName)?.keys() || [])]
      .filter((key) => !actualKeys.has(key))
      .sort()
    for (const key of unknownConsumerKeys) {
      unresolvedRendererReferences.push({
        consumers: [...consumers.get(globalName).get(key)].sort(),
        globalName,
        key
      })
    }

    return {
      entries: Object.keys(api).sort().map((key) => {
        const probeId = `${globalName}:${key}`
        const ipcChannels = [...new Set(
          (composition.probeCalls.get(probeId) || []).map(({ channel }) => channel)
        )].sort()
        return {
          consumers: [...(consumers.get(globalName)?.get(key) || [])].sort(),
          ipcChannels,
          key,
          kind: valueKind(api[key]),
          paperclipWorld: 'forbidden',
          riskDomains: riskDomainsFor(key, ipcChannels)
        }
      }),
      globalName,
      paperclipWorld: 'forbidden'
    }
  }).sort((left, right) => left.globalName.localeCompare(right.globalName))

  const preloadFiles = listFiles(preloadRoot, (filePath) => hostPath.extname(filePath) === '.js')
  const worldManifest = JSON.parse(hostFs.readFileSync(worldManifestPath, 'utf8'))
  const preloadChannels = extractPreloadChannels(preloadFiles, worldManifest)
  const publicChannels = new Set(mainWorldGlobals.flatMap(({ entries }) =>
    entries.flatMap(({ ipcChannels }) => ipcChannels)
  ))
  const privateChannels = new Set([
    'githave-paperclip-activation:nonce',
    'githave-paperclip-activation:redeem',
    'paperclip-world:bootstrap'
  ])
  const unboundPreloadChannels = preloadChannels
    .map(({ channel }) => channel)
    .filter((channel) => !publicChannels.has(channel) && !privateChannels.has(channel))
  assert.deepEqual(unboundPreloadChannels, [], 'preload channel has no public entry or private contract')

  const { mainChannelPatterns, mainChannels } = extractMainChannels()
  for (const fact of preloadChannels.filter(({ channel }) =>
    /^(?:githave-agent-|githave-project-memory:|githave-startup:)/.test(channel)
  )) {
    if (fact.methods.includes('invoke')) {
      assert.ok(
        mainChannels.some(
          ({ channel, registration }) => channel === fact.channel && registration === 'handle'
        ),
        fact.channel
      )
    }
  }
  assert.ok(publicChannels.has(STARTUP_CHANNELS.STATE))
  assert.ok(publicChannels.has(STARTUP_CHANNELS.RETRY))
  const coveredDomains = new Set([
    ...mainWorldGlobals.flatMap(({ entries }) => entries.flatMap(({ riskDomains }) => riskDomains)),
    ...mainChannels.flatMap(({ riskDomains }) => riskDomains)
  ])
  assert.deepEqual(
    riskDomainOrder.filter((domain) => !coveredDomains.has(domain)),
    [],
    'required risk-domain coverage is incomplete'
  )

  const worldRootKeys = new Set(worldManifest.methods.map(({ method }) => method.split('.')[0]))
  const worldMethodNames = new Set(worldManifest.methods.map(({ method }) => method))
  for (const surface of mainWorldGlobals) {
    assert.notEqual(surface.globalName, worldManifest.globalName)
    for (const entry of surface.entries) {
      assert.equal(worldRootKeys.has(entry.key), false, `legacy key overlaps world namespace: ${entry.key}`)
      assert.equal(worldMethodNames.has(entry.key), false, `legacy key overlaps world method: ${entry.key}`)
    }
  }
  const worldSerialized = JSON.stringify(worldManifest)
  assert.equal(worldSerialized.includes('githave-paperclip-activation:'), false)
  assert.equal(worldSerialized.includes('dynamic:*'), false)

  return {
    inventorySemantics: 'source-truth-only',
    mainChannelPatterns,
    mainChannels,
    mainWorldGlobals,
    preloadChannels,
    schemaVersion: 1,
    unresolvedRendererReferences: unresolvedRendererReferences.sort((left, right) =>
      `${left.globalName}:${left.key}`.localeCompare(`${right.globalName}:${right.key}`)
    )
  }
}

test('renderer capability inventory is bidirectionally exact with source truth', async () => {
  const expected = await buildExpectedInventory()
  if (process.env.GITHAVE_PRINT_RENDERER_CAPABILITIES === '1') {
    process.stdout.write(`${JSON.stringify(expected, null, 2)}\n`)
    return
  }
  assert.equal(
    hostFs.existsSync(inventoryPath),
    true,
    'missing config/renderer-capabilities.json after source-truth extraction succeeded'
  )
  const actual = JSON.parse(hostFs.readFileSync(inventoryPath, 'utf8'))
  assert.deepEqual(actual, expected)
})
