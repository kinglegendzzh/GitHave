// @vitest-environment jsdom

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { act, createElement, type ReactNode } from '../../ui/node_modules/react/index.js'
import { createRoot, type Root } from '../../ui/node_modules/react-dom/client.js'
import { MemoryRouter } from '../../ui/node_modules/react-router-dom/dist/index.mjs'
import { afterEach, describe, expect, it } from 'vitest'

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

type TransportCall = Readonly<{
  input: Readonly<Record<string, unknown>>
  operationId: string
}>

type RecordedCall = Readonly<{
  input: Readonly<Record<string, unknown>>
  method: string
  operationId: string
}>

function upstreamPath(relativePath: string): string {
  return path.join(upstreamRoot, ...relativePath.split('/'))
}

function readUpstream(relativePath: string): string {
  return fs.readFileSync(upstreamPath(relativePath), 'utf8')
}

async function importPatched(relativePath: string): Promise<Record<string, unknown>> {
  const target = upstreamPath(relativePath)
  expect(fs.existsSync(target), `missing patched module ${relativePath}`).toBe(true)
  return import(pathToFileURL(target).href) as Promise<Record<string, unknown>>
}

function click(element: Element): void {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function findButton(container: ParentNode, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label
  )
  expect(button, `missing button ${label}`).toBeTruthy()
  return button as HTMLButtonElement
}

function workspaceLocation(container: ParentNode): string | null {
  return (
    container
      .querySelector('.githave-paperclip-workspace')
      ?.getAttribute('data-workspace-location') ?? null
  )
}

function createTransportFixture(companyId: string, companyLabel: string) {
  const calls: RecordedCall[] = []
  const issueRecords = [
    { id: `${companyId}-backlog`, label: '[Backlog] Map the workspace' },
    { id: `${companyId}-active`, label: '[In progress] Wire the transport' },
    { id: `${companyId}-done`, label: '[Done] Verify the release' }
  ]

  async function request(call: TransportCall): Promise<unknown> {
    calls.push({ input: call.input, method: 'request', operationId: call.operationId })
    if (call.operationId === 'paperclip.embedded.companies.list.v2') {
      expect(call.input).toEqual({})
      return [{ id: companyId, label: companyLabel }]
    }
    if (call.operationId === 'paperclip.embedded.issues.list.v2') {
      expect(call.input).toEqual({ companyId })
      return issueRecords.map((record) => ({ ...record }))
    }
    if (call.operationId === 'paperclip.embedded.issues.update.v2') {
      expect(Object.keys(call.input).sort()).toEqual(['id'])
      expect(call.input.id).toEqual(expect.any(String))
      const issue = issueRecords.find((record) => record.id === call.input.id)
      if (!issue) throw new Error(`unknown issue ${String(call.input.id)}`)
      return { ...issue }
    }
    throw new Error(`unexpected operation ${call.operationId}`)
  }

  return {
    calls,
    transport: Object.freeze({
      openByteStream: async () => {
        throw new Error('byte stream is out of scope for this view')
      },
      openTerminal: async () => {
        throw new Error('terminal is out of scope for this view')
      },
      request,
      subscribeLive: async () => {
        throw new Error('live stream is out of scope for this view')
      },
      subscribePlugin: async () => {
        throw new Error('plugin stream is disabled for this view')
      }
    })
  }
}

type MountedWorkspace = Readonly<{
  adapter: {
    dispose(): void
    setTheme(theme: 'dark' | 'light'): void
  }
  portal: HTMLElement
  reactRoot: Root
  root: HTMLElement
}>

async function mountWorkspace({
  initialEntry,
  theme,
  transport
}: {
  initialEntry: string
  theme: 'dark' | 'light'
  transport: object
}): Promise<MountedWorkspace> {
  const [{ EmbeddedWorkspaceApp }, { createEmbeddedHostAdapters }, { PortalHostProvider }] =
    await Promise.all([
      importPatched('ui/src/embed/EmbeddedWorkspaceApp.tsx'),
      importPatched('ui/src/embed-host.ts'),
      importPatched('ui/src/context/PortalHostContext.tsx')
    ])
  const root = document.createElement('section')
  const portal = document.createElement('section')
  document.body.append(root, portal)
  const adapter = (
    createEmbeddedHostAdapters as (input: {
      portalRoot: HTMLElement
      root: HTMLElement
      theme: 'dark' | 'light'
      transport: object
    }) => MountedWorkspace['adapter']
  )({ portalRoot: portal, root, theme, transport })
  const reactRoot = createRoot(root)

  await act(async () => {
    reactRoot.render(
      createElement(
        PortalHostProvider as (props: {
          children: ReactNode
          portalHost: HTMLElement
        }) => ReactNode,
        { portalHost: portal },
        createElement(
          MemoryRouter,
          { initialEntries: [initialEntry] },
          createElement(EmbeddedWorkspaceApp as (props: { transport: object }) => ReactNode, {
            transport
          })
        )
      )
    )
  })
  return { adapter, portal, reactRoot, root }
}

describe('Paperclip embedded workspace UI', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('keeps the retired workspace shell closed, isolated, and unable to mint update fields', async () => {
    const firstFixture = createTransportFixture('company-a', 'Acme Alpha')
    const secondFixture = createTransportFixture('company-b', 'Beta Works')
    const first = await mountWorkspace({
      initialEntry: '/',
      theme: 'dark',
      transport: firstFixture.transport
    })
    const second = await mountWorkspace({
      initialEntry: '/companies/company-b',
      theme: 'light',
      transport: secondFixture.transport
    })

    try {
      expect(first.root.getAttribute('data-paperclip-theme')).toBe('dark')
      expect(second.root.getAttribute('data-paperclip-theme')).toBe('light')
      expect(first.root.textContent).toContain('Acme Alpha')
      expect(second.root.textContent).toContain('Beta Works')
      expect(second.root.querySelector('[data-workspace-view="board"]')).toBeTruthy()
      expect(second.root.querySelectorAll('[data-task-card="true"]')).toHaveLength(3)

      await act(async () => click(findButton(first.root, 'Acme Alpha')))
      expect(workspaceLocation(first.root)).toBe('/companies/company-a')
      expect(first.root.querySelectorAll('[data-task-card="true"]')).toHaveLength(3)
      expect(first.root.querySelector('[data-task-lane="backlog"]')?.textContent).toContain(
        'Map the workspace'
      )
      expect(first.root.querySelector('[data-task-lane="in-progress"]')?.textContent).toContain(
        'Wire the transport'
      )
      expect(first.root.querySelector('[data-task-lane="done"]')?.textContent).toContain(
        'Verify the release'
      )

      const activeCard = first.root.querySelector(
        '[data-task-card-id="company-a-active"]'
      ) as HTMLElement
      expect(activeCard).toBeTruthy()
      act(() => activeCard.dispatchEvent(new Event('dragstart', { bubbles: true })))
      const doneLane = first.root.querySelector('[data-task-lane="done"]') as HTMLElement
      await act(async () => {
        doneLane.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }))
        doneLane.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
      })
      expect(
        firstFixture.calls.some(
          ({ input, operationId }) =>
            operationId === 'paperclip.embedded.issues.update.v2' &&
            input.id === 'company-a-active' &&
            Object.keys(input).length === 1
        )
      ).toBe(true)
      expect(doneLane.textContent).not.toContain('Wire the transport')
      expect(
        first.root.querySelector('[data-task-lane="in-progress"]')?.textContent
      ).toContain('Wire the transport')

      const movedCard = first.root.querySelector(
        '[data-task-card-id="company-a-active"]'
      ) as HTMLElement
      act(() => movedCard.dispatchEvent(new FocusEvent('focusin', { bubbles: true })))
      expect(first.portal.querySelector('[role="tooltip"]')?.textContent).toContain(
        'Open task details'
      )
      expect(second.portal.querySelector('[role="tooltip"]')).toBeNull()
      await act(async () => click(findButton(movedCard, 'Inspect')))
      expect(first.portal.querySelector('[role="dialog"]')?.textContent).toContain(
        'Wire the transport'
      )
      expect(second.portal.querySelector('[role="dialog"]')).toBeNull()
      await act(async () => click(findButton(first.portal, 'Close')))

      await act(async () => click(findButton(movedCard, 'Wire the transport')))
      expect(workspaceLocation(first.root)).toBe(
        '/companies/company-a/issues/company-a-active'
      )
      expect(first.root.querySelector('[data-workspace-view="issue"]')).toBeTruthy()
      await act(async () => click(findButton(first.root, 'Back')))
      expect(workspaceLocation(first.root)).toBe('/companies/company-a')
      expect(workspaceLocation(second.root)).toBe('/companies/company-b')

      first.root.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      first.root.dispatchEvent(new Event('dragenter', { bubbles: true }))
      expect(first.root.getAttribute('data-paperclip-focus-within')).toBe('true')
      expect(first.root.getAttribute('data-paperclip-drag-active')).toBe('true')
      expect(second.root.getAttribute('data-paperclip-focus-within')).toBeNull()
      expect(second.root.getAttribute('data-paperclip-drag-active')).toBeNull()
      first.adapter.setTheme('light')
      expect(first.root.getAttribute('data-paperclip-theme')).toBe('light')
      expect(second.root.getAttribute('data-paperclip-theme')).toBe('light')

      act(() => first.reactRoot.unmount())
      first.adapter.dispose()
      first.adapter.dispose()
      expect(first.root.getAttribute('data-paperclip-theme')).toBeNull()
      expect(first.portal.childElementCount).toBe(0)
      expect(second.root.querySelectorAll('[data-task-card="true"]')).toHaveLength(3)
      expect(second.root.getAttribute('data-paperclip-theme')).toBe('light')
    } finally {
      if (first.root.childElementCount > 0) act(() => first.reactRoot.unmount())
      first.adapter.dispose()
      act(() => second.reactRoot.unmount())
      second.adapter.dispose()
    }
  })

  it('rejects response extras, unknown transport or UI plugins, and browser authority', async () => {
    const [{ createLockedOperationTransport }, { listCompanies }, embedModule] = await Promise.all([
      importPatched('ui/src/embed/locked-operation-transport.ts'),
      importPatched('ui/src/embed/operations.ts'),
      (async () => {
        const globalRecord = globalThis as Record<string, unknown>
        const priorHost = Object.getOwnPropertyDescriptor(globalRecord, 'paperclipHost')
        Object.defineProperty(globalRecord, 'paperclipHost', {
          configurable: true,
          value: Object.freeze({
            lifecycle: Object.freeze({ onHostEvent: () => () => undefined }),
            transport: Object.freeze({})
          })
        })
        try {
          return await importPatched('ui/src/embed.tsx')
        } finally {
          if (priorHost) Object.defineProperty(globalRecord, 'paperclipHost', priorHost)
          else delete globalRecord.paperclipHost
        }
      })()
    ])
    const exactMethods = {
      openByteStream: async () => ({ cancel() {}, read: async () => null }),
      openTerminal: async () => ({ close() {}, read: async () => null, write: async () => {} }),
      request: async () => [{ extra: true, id: 'company-a', label: 'Acme Alpha' }],
      subscribeLive: async () => ({ close() {}, next: async () => null }),
      subscribePlugin: async () => ({ close() {}, next: async () => null })
    }
    expect(() =>
      (createLockedOperationTransport as (value: unknown) => unknown)({
        ...exactMethods,
        fetch: () => undefined
      })
    ).toThrowError(/surface is not exact/)
    const locked = (createLockedOperationTransport as (value: unknown) => object)(exactMethods)
    await expect(
      (listCompanies as (transport: object) => Promise<unknown>)(locked)
    ).rejects.toMatchObject({ code: 'EMBEDDED_OPERATION_RESPONSE_INVALID' })

    const createEmbeddedMountController = embedModule.createEmbeddedMountController as (input: {
      createQueryClient(): { clear(): void }
      createRoot(): { render(node: unknown): void; unmount(): void }
      renderTree(): unknown
    }) => {
      mount(input: {
        container: object
        initialEntries: readonly string[]
        runtimePlugins?: unknown
      }): unknown
    }
    let allocations = 0
    const controller = createEmbeddedMountController({
      createQueryClient() {
        allocations += 1
        return { clear() {} }
      },
      createRoot() {
        allocations += 1
        return { render() {}, unmount() {} }
      },
      renderTree() {
        return null
      }
    })
    expect(() =>
      controller.mount({
        container: {},
        initialEntries: ['/'],
        runtimePlugins: [{ id: 'unknown-plugin' }]
      })
    ).toThrowError(expect.objectContaining({ code: 'EMBEDDED_UI_RUNTIME_PLUGIN_DISABLED' }))
    expect(allocations).toBe(0)

    const workspaceSource = readUpstream('ui/src/embed/EmbeddedWorkspaceApp.tsx')
    const operationSource = readUpstream('ui/src/embed/operations.ts')
    expect(`${workspaceSource}\n${operationSource}`).not.toMatch(
      /\b(?:BrowserRouter|fetch|XMLHttpRequest|WebSocket|EventSource)\b|https?:\/\/|file:\/\//
    )
    expect(`${workspaceSource}\n${operationSource}`).not.toMatch(
      /["'](?:path|cwd|shell|command|url|token)["']\s*:/i
    )
    expect(operationSource).toContain('operationId: "paperclip.embedded.issues.update.v2"')
  })
})
