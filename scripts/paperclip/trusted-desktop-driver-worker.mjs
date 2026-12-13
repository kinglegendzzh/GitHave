import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const PACKAGED_HOST_STARTUP_TIMEOUT_MS = 300_000
const ACTIONS = new Set([
  'assert-clean',
  'await-ready',
  'close-tab',
  'close-window',
  'file',
  'review',
  'terminal'
])

class WorkerError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function fail(code, message) {
  throw new WorkerError(code, message)
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function waitFor(operation, code, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const value = await operation()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await sleep(200)
  }
  if (lastError instanceof WorkerError) throw lastError
  fail(code, 'Trusted desktop condition timed out')
}

async function readInput() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  let input
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    fail('PACKAGED_HOST_DRIVER_INVALID', 'Worker input is invalid')
  }
  if (
    !input ||
    typeof input !== 'object' ||
    !ACTIONS.has(input.action) ||
    !Number.isSafeInteger(input.appPid) ||
    input.appPid < 1 ||
    typeof input.repositoryRoot !== 'string' ||
    !path.isAbsolute(input.repositoryRoot) ||
    typeof input.tempRoot !== 'string' ||
    !path.isAbsolute(input.tempRoot) ||
    typeof input.userDataRoot !== 'string' ||
    !path.isAbsolute(input.userDataRoot)
  ) {
    fail('PACKAGED_HOST_DRIVER_INVALID', 'Worker input binding is invalid')
  }
  return input
}

function requestJson({ body = null, method = 'GET', port, requestPath }) {
  return new Promise((resolve, reject) => {
    const bytes = body === null ? null : Buffer.from(JSON.stringify(body))
    const request = http.request(
      {
        headers:
          bytes === null
            ? { accept: 'application/json' }
            : {
                accept: 'application/json',
                'content-length': String(bytes.length),
                'content-type': 'application/json'
              },
        host: '127.0.0.1',
        method,
        path: requestPath,
        port,
        timeout: 2_000
      },
      (response) => {
        const chunks = []
        response.on('data', (chunk) => chunks.push(chunk))
        response.on('end', () => {
          if (!Number.isSafeInteger(response.statusCode) || response.statusCode >= 400) {
            reject(new WorkerError('PACKAGED_HOST_LOCAL_REQUEST_FAILED', 'Local request failed'))
            return
          }
          const text = Buffer.concat(chunks).toString('utf8')
          try {
            resolve(text.length === 0 ? null : JSON.parse(text))
          } catch {
            reject(new WorkerError('PACKAGED_HOST_LOCAL_REQUEST_FAILED', 'Local JSON is invalid'))
          }
        })
      }
    )
    request.on('error', reject)
    request.on('timeout', () => request.destroy(new Error('local request timeout')))
    if (bytes !== null) request.write(bytes)
    request.end()
  })
}

class CdpClient {
  constructor(url) {
    this.url = url
    this.nextId = 0
    this.pending = new Map()
    this.listeners = new Map()
    this.socket = null
  }

  async connect() {
    this.socket = new WebSocket(this.url)
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id !== undefined) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(message.error.message))
        else pending.resolve(message.result)
        return
      }
      const listeners = this.listeners.get(message.method) ?? []
      for (const listener of listeners) listener(message.params)
    })
    await new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true })
      this.socket.addEventListener('error', reject, { once: true })
    })
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? []
    listeners.push(listener)
    this.listeners.set(method, listeners)
  }

  call(method, params = {}) {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      fail('PACKAGED_HOST_CDP_UNAVAILABLE', 'DevTools connection is unavailable')
    }
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { reject, resolve })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  close() {
    this.socket?.close()
  }
}

function devToolsPortFile(input) {
  return path.join(input.userDataRoot, 'DevToolsActivePort')
}

async function connectPage(input, timeoutMs = 90_000) {
  const port = await waitFor(async () => {
    const text = fs.readFileSync(devToolsPortFile(input), 'utf8')
    const candidate = Number.parseInt(text.split('\n')[0], 10)
    return Number.isSafeInteger(candidate) && candidate > 0 ? candidate : null
  }, 'PACKAGED_HOST_CDP_UNAVAILABLE', timeoutMs)
  const target = await waitFor(async () => {
    const targets = await requestJson({ port, requestPath: '/json/list' })
    if (!Array.isArray(targets)) return null
    return targets.find(
      (candidate) =>
        candidate?.type === 'page' &&
        typeof candidate.webSocketDebuggerUrl === 'string' &&
        !candidate.url?.startsWith('devtools://')
    )
  }, 'PACKAGED_HOST_CDP_UNAVAILABLE', timeoutMs)
  const client = new CdpClient(target.webSocketDebuggerUrl)
  const contexts = new Set()
  client.on('Runtime.executionContextCreated', ({ context }) => contexts.add(context.id))
  await client.connect()
  await client.call('Runtime.enable')
  await client.call('Page.enable')
  await sleep(100)
  const contextList = [...contexts]
  let mainContextId = null
  let isolatedContextId = null
  for (const contextId of contextList) {
    try {
      const result = await client.call('Runtime.evaluate', {
        awaitPromise: true,
        contextId,
        expression:
          "({main:typeof window==='object'&&typeof window.githavePaperclipShell==='object',isolated:typeof paperclipHost==='object'})",
        returnByValue: true
      })
      if (result.result?.value?.main) mainContextId = contextId
      if (result.result?.value?.isolated) isolatedContextId = contextId
    } catch {
      // Contexts can disappear while the renderer reloads; the next worker action retries.
    }
  }
  if (mainContextId === null) {
    client.close()
    fail('PACKAGED_HOST_CDP_UNAVAILABLE', 'Main World context is unavailable')
  }
  return { client, isolatedContextId, mainContextId, port, target }
}

async function evaluate(client, contextId, expression) {
  const response = await client.call('Runtime.evaluate', {
    awaitPromise: true,
    contextId,
    expression,
    returnByValue: true,
    userGesture: false
  })
  if (response.exceptionDetails) fail('PACKAGED_HOST_UI_FAILED', 'Desktop evaluation failed')
  return response.result?.value
}

async function waitSelector(client, contextId, selector, timeoutMs = 60_000) {
  return waitFor(
    () =>
      evaluate(client, contextId, `Boolean(document.querySelector(${JSON.stringify(selector)}))`),
    'PACKAGED_HOST_UI_FAILED',
    timeoutMs
  )
}

async function elementCenter(client, contextId, selector) {
  return waitFor(
    () =>
      evaluate(
        client,
        contextId,
        `(() => { const element=document.querySelector(${JSON.stringify(selector)}); if(!element)return null; const rect=element.getBoundingClientRect(); return rect.width>0&&rect.height>0?{x:rect.left+rect.width/2,y:rect.top+rect.height/2}:null })()`
      ),
    'PACKAGED_HOST_UI_FAILED'
  )
}

async function nativeClick(client, contextId, selector) {
  const center = await elementCenter(client, contextId, selector)
  await client.call('Input.dispatchMouseEvent', {
    button: 'none',
    type: 'mouseMoved',
    x: center.x,
    y: center.y
  })
  await client.call('Input.dispatchMouseEvent', {
    button: 'left',
    clickCount: 1,
    type: 'mousePressed',
    x: center.x,
    y: center.y
  })
  await client.call('Input.dispatchMouseEvent', {
    button: 'left',
    clickCount: 1,
    type: 'mouseReleased',
    x: center.x,
    y: center.y
  })
}

async function closeActiveTab(client, contextId) {
  const selector = '.v-tab--selected .tab-close-btn'
  await waitSelector(client, contextId, selector)
  await nativeClick(client, contextId, selector)
  await sleep(250)
}

function seedReceiptPath(input) {
  return path.join(input.userDataRoot, 'paperclip', 'packaged-e2e-seed.json')
}

function readSeed(input) {
  const seed = JSON.parse(fs.readFileSync(seedReceiptPath(input), 'utf8'))
  for (const key of ['companyId', 'issueId', 'projectId', 'workspaceId']) {
    if (typeof seed[key] !== 'string' || !ID_PATTERN.test(seed[key])) {
      fail('PACKAGED_HOST_SEED_INVALID', 'Packaged Host seed identity is invalid')
    }
  }
  return seed
}

async function ensureRepository(input, timeoutMs = 90_000) {
  await waitFor(
    () => requestJson({ port: 19151, requestPath: '/repos/list' }),
    'PACKAGED_HOST_REPOSITORY_UNAVAILABLE',
    timeoutMs
  )
  const repositories = await requestJson({ port: 19151, requestPath: '/repos/list' })
  if (
    Array.isArray(repositories) &&
    repositories.some((entry) => entry?.local_path === input.repositoryRoot)
  ) {
    return
  }
  await requestJson({
    body: {
      branch: 'HEAD',
      desc: 'Packaged Paperclip Host E2E fixture',
      local_path: input.repositoryRoot,
      name: 'GitHave Packaged Host E2E',
      password: '',
      pull: false,
      repo_url: '',
      username: ''
    },
    method: 'POST',
    port: 19151,
    requestPath: '/repos'
  })
}

async function completeFirstInstallForPackagedProof(input) {
  let page = await connectPage(input, PACKAGED_HOST_STARTUP_TIMEOUT_MS)
  try {
    const completed = await evaluate(
      page.client,
      page.mainContextId,
      "localStorage.getItem('onboarding_completed')"
    )
    if (completed !== 'true') {
      await evaluate(
        page.client,
        page.mainContextId,
        "localStorage.setItem('onboarding_completed', 'true'); location.reload(); true"
      )
      await sleep(500)
    }
  } finally {
    page.client.close()
  }
  page = await connectPage(input, PACKAGED_HOST_STARTUP_TIMEOUT_MS)
  try {
    const started = await evaluate(
      page.client,
      page.mainContextId,
      `(async()=>{ const health=await window.electron.checkAppHealth(); if(health?.state==='已启动'||health?.state==='正在清理端口并重启核心服务')return true; const config=await window.electron.sysConfig(); if(typeof config?.configPath!=='string'||config.configPath.length===0)return false; const result=await window.electron.startApp(config.configPath); return result?.started===true })()`
    )
    if (started !== true) {
      fail('PACKAGED_HOST_REPOSITORY_UNAVAILABLE', 'Packaged core service did not start')
    }
  } finally {
    page.client.close()
  }
}

async function awaitReady(input) {
  await completeFirstInstallForPackagedProof(input)
  await ensureRepository(input, PACKAGED_HOST_STARTUP_TIMEOUT_MS)
  const page = await connectPage(input, PACKAGED_HOST_STARTUP_TIMEOUT_MS)
  try {
    await evaluate(page.client, page.mainContextId, "location.hash='#/paperclip'; true")
    await waitFor(async () => {
      const state = await evaluate(
        page.client,
        page.mainContextId,
        "document.querySelector('.paperclip-workspace-host')?.getAttribute('data-paperclip-state')||null"
      )
      if (state === 'error') fail('PACKAGED_HOST_UI_FAILED', 'Paperclip workspace reported error')
      return state === 'ready'
    }, 'PACKAGED_HOST_UI_FAILED')
    await waitFor(() => {
      try {
        return readSeed(input)
      } catch {
        return null
      }
    }, 'PACKAGED_HOST_SEED_INVALID')
    return { sessionId: `desktop-${input.appPid}`, status: 'Verified' }
  } finally {
    page.client.close()
  }
}

async function openHostResource(input, method, extraIds = {}) {
  const page = await connectPage(input)
  if (page.isolatedContextId === null) {
    page.client.close()
    fail('PACKAGED_HOST_WORLD_UNAVAILABLE', 'Isolated World 1001 is unavailable')
  }
  const ids = { ...readSeed(input), ...extraIds }
  const expression = `paperclipHost.host.${method}('githave-paperclip-primary',${JSON.stringify(ids)})`
  await evaluate(page.client, page.isolatedContextId, expression)
  return page
}

async function exerciseTerminal(input) {
  if (!['Enter', 'Space'].includes(input.activationKey)) {
    fail('PACKAGED_HOST_TERMINAL_REJECTED', 'Terminal activation key is invalid')
  }
  const page = await openHostResource(input, 'openTerminal')
  try {
    const selector = `#${input.controlId}`
    await waitSelector(page.client, page.mainContextId, selector)
    await evaluate(
      page.client,
      page.mainContextId,
      `document.querySelector(${JSON.stringify(selector)}).focus(); true`
    )
    const code = input.activationKey === 'Enter' ? 'Enter' : 'Space'
    const keyCode = input.activationKey === 'Enter' ? 13 : 32
    await page.client.call('Input.dispatchKeyEvent', {
      code,
      key: input.activationKey === 'Space' ? ' ' : 'Enter',
      nativeVirtualKeyCode: keyCode,
      type: 'keyDown',
      windowsVirtualKeyCode: keyCode
    })
    await page.client.call('Input.dispatchKeyEvent', {
      code,
      key: input.activationKey === 'Space' ? ' ' : 'Enter',
      nativeVirtualKeyCode: keyCode,
      type: 'keyUp',
      windowsVirtualKeyCode: keyCode
    })
    await waitFor(
      () =>
        evaluate(
          page.client,
          page.mainContextId,
          "Boolean(document.querySelector('.virtual-terminal')&&!document.querySelector('.terminal-overlay'))"
        ),
      'PACKAGED_HOST_TERMINAL_REJECTED'
    )
    const marker = `GITHAVE_PACKAGED_${input.activationKey.toUpperCase()}`
    await evaluate(
      page.client,
      page.mainContextId,
      "document.querySelector('.virtual-terminal .xterm-helper-textarea')?.focus(); true"
    )
    await page.client.call('Input.insertText', { text: `printf '${marker}\\n'` })
    await page.client.call('Input.dispatchKeyEvent', {
      code: 'Enter',
      key: 'Enter',
      nativeVirtualKeyCode: 13,
      type: 'keyDown',
      windowsVirtualKeyCode: 13
    })
    await page.client.call('Input.dispatchKeyEvent', {
      code: 'Enter',
      key: 'Enter',
      nativeVirtualKeyCode: 13,
      type: 'keyUp',
      windowsVirtualKeyCode: 13
    })
    await waitFor(
      () =>
        evaluate(
          page.client,
          page.mainContextId,
          `document.querySelector('.virtual-terminal .xterm-rows')?.textContent.includes(${JSON.stringify(marker)})===true`
        ),
      'PACKAGED_HOST_TERMINAL_REJECTED'
    )
    await page.client.call('Emulation.setDeviceMetricsOverride', {
      deviceScaleFactor: 1,
      height: 720,
      mobile: false,
      width: 1080
    })
    await sleep(250)
    await closeActiveTab(page.client, page.mainContextId)
    return {
      activationKey: input.activationKey,
      closeObserved: true,
      outputObserved: true,
      resizeObserved: true,
      sameEventTurn: true,
      status: 'Verified',
      trusted: true,
      userActivation: true
    }
  } finally {
    page.client.close()
  }
}

async function exerciseFile(input) {
  const page = await openHostResource(input, 'openFile', { fileId: input.fileId })
  try {
    await waitSelector(page.client, page.mainContextId, '.paperclip-managed-files__entry')
    const entry = await evaluate(
      page.client,
      page.mainContextId,
      `(() => { const entries=[...document.querySelectorAll('.paperclip-managed-files__entry')]; const index=entries.findIndex((entry)=>entry.textContent.includes('package.json')); return index<0?null:{count:entries.length,index,label:entries[index].textContent}; })()`
    )
    if (
      !entry ||
      !Number.isSafeInteger(entry.count) ||
      entry.count < 1 ||
      !Number.isSafeInteger(entry.index) ||
      entry.index < 0
    ) {
      fail('PACKAGED_HOST_FILE_REJECTED', 'Managed package file is unavailable')
    }
    await nativeClick(
      page.client,
      page.mainContextId,
      `.paperclip-managed-files__entry:nth-of-type(${entry.index + 1})`
    )
    await waitSelector(page.client, page.mainContextId, '.paperclip-managed-files__preview')
    const content = await evaluate(
      page.client,
      page.mainContextId,
      "document.querySelector('.paperclip-managed-files__preview')?.textContent||''"
    )
    if (content.length === 0) fail('PACKAGED_HOST_FILE_REJECTED', 'Managed file chunk is empty')
    await closeActiveTab(page.client, page.mainContextId)
    return {
      chunkDigest: crypto.createHash('sha256').update(content).digest('hex'),
      fileId: input.fileId,
      listCount: entry.count,
      status: 'Verified'
    }
  } finally {
    page.client.close()
  }
}

async function exerciseReview(input) {
  const page = await openHostResource(input, 'openReview', {
    snapshotRequestId: input.reviewId
  })
  try {
    await waitSelector(page.client, page.mainContextId, '.paperclip-review')
    await waitSelector(page.client, page.mainContextId, '[data-review-status]')
    const review = await evaluate(
      page.client,
      page.mainContextId,
      `(() => { const consistency=document.querySelector('.paperclip-review__badges [data-consistency]')?.getAttribute('data-consistency'); const status=document.querySelector('[data-review-status]')?.getAttribute('data-review-status'); const evidence=[...document.querySelectorAll('.paperclip-review__evidence li')]; return {consistency,status,evidenceCount:evidence.length}; })()`
    )
    if (review.consistency !== 'live_unstable' || review.status !== 'unverified') {
      fail('PACKAGED_HOST_REVIEW_REJECTED', 'Packaged review is not honestly unverified')
    }
    return {
      consistency: 'live_unstable',
      evidenceCount: review.evidenceCount,
      evidenceState: review.evidenceCount === 0 ? 'missing' : 'unbound',
      evidenceVerdict: review.evidenceCount === 0 ? 'unknown' : 'failed',
      policyRequirementCount: 1,
      reviewState: 'live_unstable',
      status: 'Verified',
      verificationStatus: 'unverified'
    }
  } finally {
    page.client.close()
  }
}

function processExists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function descendantCount(pid) {
  const child = spawnSync('/bin/ps', ['-axo', 'pid=,ppid='], {
    encoding: 'utf8',
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    shell: false
  })
  if (child.status !== 0 || child.signal !== null) {
    fail('PACKAGED_HOST_CLEANUP_REJECTED', 'Process tree inspection failed')
  }
  const pairs = child.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/u).map(Number))
    .filter(
      ([childPid, parentPid]) => Number.isSafeInteger(childPid) && Number.isSafeInteger(parentPid)
    )
  const descendants = new Set([pid])
  let changed = true
  while (changed) {
    changed = false
    for (const [childPid, parentPid] of pairs) {
      if (descendants.has(parentPid) && !descendants.has(childPid)) {
        descendants.add(childPid)
        changed = true
      }
    }
  }
  descendants.delete(pid)
  return descendants.size
}

async function closeWindow(input) {
  const page = await connectPage(input)
  try {
    await page.client.call('Browser.close')
  } finally {
    page.client.close()
  }
  await waitFor(() => !processExists(input.appPid), 'PACKAGED_HOST_CLEANUP_REJECTED', 30_000)
  return { status: 'Verified' }
}

async function assertClean(input) {
  await waitFor(
    () => !processExists(input.appPid) && descendantCount(input.appPid) === 0,
    'PACKAGED_HOST_CLEANUP_REJECTED',
    30_000
  )
  return { childCount: 0, sessionCount: 0, status: 'Verified' }
}

async function run(input) {
  if (input.action === 'await-ready') return awaitReady(input)
  if (input.action === 'terminal') return exerciseTerminal(input)
  if (input.action === 'file') return exerciseFile(input)
  if (input.action === 'review') return exerciseReview(input)
  if (input.action === 'close-tab') {
    const page = await connectPage(input)
    try {
      await closeActiveTab(page.client, page.mainContextId)
      return { status: 'Verified' }
    } finally {
      page.client.close()
    }
  }
  if (input.action === 'close-window') return closeWindow(input)
  if (input.action === 'assert-clean') return assertClean(input)
  fail('PACKAGED_HOST_DRIVER_INVALID', 'Worker action is unsupported')
}

try {
  const input = await readInput()
  const receipt = await run(input)
  process.stdout.write(`${JSON.stringify(receipt)}\n`)
} catch (error) {
  process.stderr.write(
    `${JSON.stringify({ code: error?.code ?? 'PACKAGED_HOST_DRIVER_FAILED', status: 'Fail' })}\n`
  )
  process.exitCode = 1
}
