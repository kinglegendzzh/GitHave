import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { parse } = require('@vue/compiler-sfc')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const hostPath = path.join(repositoryRoot, 'src/renderer/src/views3/PaperclipWorkspaceHost.vue')

test('owns one stable Paperclip lifecycle mount without mirroring business entities', () => {
  assert.equal(
    fs.existsSync(hostPath),
    true,
    'PaperclipWorkspaceHost.vue must implement the adjacent GREEN'
  )

  const source = fs.readFileSync(hostPath, 'utf8')
  const parsed = parse(source, { filename: hostPath })
  assert.deepEqual(parsed.errors, [])
  assert.ok(parsed.descriptor.template)
  assert.ok(parsed.descriptor.scriptSetup)

  const template = parsed.descriptor.template.content
  const script = parsed.descriptor.scriptSetup.content
  assert.match(template, /:key=["']stableKey["']/)
  assert.match(template, /:id=["']rootId["'][^>]*ref=["']rootElement["']/)
  assert.match(template, /:id=["']portalId["'][^>]*ref=["']portalElement["']/)
  assert.ok(
    template.indexOf('ref="portalElement"') >
      template.indexOf('data-paperclip-workspace-professional'),
    'the portal must be a host-level sibling after both surfaces so modal layers escape the simple surface stacking context'
  )
  assert.match(template, /data-paperclip-workspace-mode-switch/)
  assert.match(template, /data-paperclip-workspace-simple/)
  assert.match(template, /data-paperclip-workspace-professional/)
  assert.match(template, /data-paperclip-workspace-canvas/)
  assert.match(template, /<AgentFlowWorkspace\s+embedded/)
  assert.match(
    template,
    /ref=["']professionalViewElement["'][^>]*data-paperclip-workspace-professional/
  )
  assert.doesNotMatch(template, /<iframe|paperclip-ui:\/\/app/i)
  assert.doesNotMatch(template, /v-if=["']workspaceMode\s*===/)
  assert.match(template, /data-paperclip-native-diagnostic/)
  assert.match(template, /role=["'](?:alert|status)["']/)

  assert.match(script, /const\s+stableKey\s*=\s*normalizeStableKey\(props\.instanceKey\)/)
  assert.match(script, /const\s+instanceId\s*=\s*`githave-paperclip-\$\{stableKey\}`/)
  assert.match(script, /const\s+rootId\s*=\s*`githave-paperclip-root-\$\{stableKey\}`/)
  assert.match(script, /const\s+portalId\s*=\s*`githave-paperclip-portal-\$\{stableKey\}`/)
  assert.match(
    script,
    /const\s+workspaceMode\s*=\s*ref\(closedWorkspaceMode\(route\.query\.mode\)\)/
  )
  assert.match(script, /const\s+professionalViewElement\s*=\s*ref\(null\)/)
  assert.match(script, /import\s*\{\s*clipProfessionalViewBounds\s*\}/)
  assert.match(script, /new\s+ResizeObserver\s*\(/)
  assert.match(
    script,
    /const\s+element\s*=\s*professionalViewElement\.value[\s\S]*const\s+rect\s*=\s*element\.getBoundingClientRect\s*\(\s*\)/
  )
  assert.match(
    script,
    /window\.electron\.setPaperclipProfessionalView\s*\(\s*\{\s*active,\s*bounds\s*\}\s*\)/
  )
  assert.match(
    script,
    /clipProfessionalViewBounds\s*\(\s*\{[\s\S]*height:\s*window\.innerHeight[\s\S]*width:\s*window\.innerWidth/
  )
  assert.doesNotMatch(script, /professionalFrameSource|paperclip-ui:\/\/app|URLSearchParams/)
  assert.equal((script.match(/\.mount\s*\(/g) ?? []).length, 1)
  assert.equal((script.match(/\.navigate\s*\(/g) ?? []).length, 1)
  assert.equal((script.match(/\.setTheme\s*\(/g) ?? []).length, 1)
  assert.equal((script.match(/\.dispose\s*\(/g) ?? []).length, 1)
  assert.match(
    script,
    /function\s+navigateWorkspace\s*\(\s*location\s*\)[\s\S]*githavePaperclipShell\.navigate\s*\(/,
    'all host-driven refreshes must reuse the closed lifecycle navigation path'
  )
  assert.match(
    script,
    /function\s+selectWorkspaceMode\s*\(\s*mode\s*\)[\s\S]*previousMode\s*=\s*workspaceMode\.value[\s\S]*previousMode\s*===\s*['"]professional['"]\s*&&\s*mode\s*===\s*['"]simple['"][\s\S]*navigateWorkspace\s*\(\s*props\.location\s*\)/,
    'returning from the native surface must invalidate and refetch the simple surface'
  )
  assert.match(script, /onMounted\(mountWorkspace\)/)
  assert.match(script, /onBeforeUnmount\(disposeWorkspace\)/)
  assert.match(script, /if\s*\(mountStarted\.value\)\s*return/)
  assert.match(script, /if\s*\(disposeStarted\.value\)\s*return/)
  assert.match(
    script,
    /function\s+releaseMountedInstance\s*\(\s*\)[\s\S]*if\s*\(!mounted\.value\)\s*return[\s\S]*githavePaperclipShell\.dispose\s*\(/,
    'an unmounted slow-start workspace must not dispose an instance that Main never created'
  )
  assert.doesNotMatch(
    script,
    /if\s*\(mountStarted\.value\)\s*\{[\s\S]*githavePaperclipShell\.dispose\s*\(/,
    'mountStarted is not proof that the lifecycle mount receipt was accepted'
  )
  assert.match(script, /function\s+nextRevision\s*\(\)/)
  assert.match(script, /revision:\s*revision/)
  assert.match(script, /location:\s*closedLocation\(location,\s*revision\)/)
  assert.match(script, /watch\(\s*\(\)\s*=>\s*props\.location/)
  assert.match(script, /watch\(\s*\(\)\s*=>\s*props\.theme/)
  assert.match(
    script,
    /const\s+WORKSPACE_DIAGNOSTIC_DELAYS_MS\s*=\s*Object\.freeze\(\[0,\s*250,\s*2000\]\)/,
    'development diagnostics must sample the immediate, settled, and delayed DOM states'
  )
  assert.match(script, /const\s+MOUNT_PENDING_DIAGNOSTIC_MS\s*=\s*5000/)
  assert.match(script, /getBoundingClientRect\s*\(\s*\)/)
  assert.match(script, /window\.getComputedStyle\s*\(/)
  assert.match(script, /childElementCount/)
  assert.match(script, /querySelectorAll\s*\(\s*['"]\*['"]\s*\)/)
  assert.match(script, /console\.info\s*\(\s*['"]\[PaperclipWorkspaceDiagnostics\]['"]/)
  assert.match(
    script,
    /console\.info\s*\(\s*['"]\[PaperclipWorkspaceDiagnostics\]['"]\s*,\s*JSON\.stringify\(snapshot\)\s*\)/,
    'copied DevTools logs must retain the complete closed diagnostic snapshot'
  )
  assert.match(script, /scheduleWorkspaceDiagnostics\s*\(\s*['"]mount-accepted['"]\s*\)/)
  assert.match(script, /await waitForEmbeddedWorkspaceContent\(\)/)
  assert.match(script, /PAPERCLIP_CONTENT_TIMEOUT/)
  assert.match(
    script,
    /catch\s*\(error\)\s*\{[\s\S]*if\s*\(mounted\.value\)\s*\{[\s\S]*await\s+releaseMountedInstance\(\)/,
    'a rejected content-ready check must release the accepted lifecycle mount before retry'
  )
  assert.match(
    script,
    /const\s+EMBEDDED_WORKSPACE_READY_SELECTOR\s*=\s*['"]\[data-paperclip-embedded-layout\]\[data-paperclip-visual-system\]['"]/
  )
  assert.doesNotMatch(script, /querySelector\(\s*['"]\.githave-paperclip-workspace['"]\s*\)/)
  assert.match(
    script,
    /recordWorkspaceObservation\s*\(\s*['"]vue-mounted['"]\s*\)[\s\S]*githavePaperclipShell\.mount\s*\(/,
    'the Vue boundary must be observable before awaiting the Main lifecycle call'
  )
  assert.match(script, /recordWorkspaceObservation\s*\(\s*['"]mount-pending:5000ms['"]\s*\)/)
  assert.match(script, /mountPendingTimer[\s\S]*clearTimeout/)
  assert.match(script, /diagnosticTimers[\s\S]*clearTimeout/)

  const consumedShellKeys = [...script.matchAll(/githavePaperclipShell\s*\.\s*(\w+)/g)]
    .map((match) => match[1])
    .sort()
  assert.deepEqual(consumedShellKeys, [
    'ackHostIntent',
    'dispose',
    'mount',
    'navigate',
    'onHostIntent',
    'setLocale',
    'setLocale',
    'setTheme'
  ])
  const consumedElectronKeys = [
    ...new Set([...script.matchAll(/window\.electron\s*\.\s*(\w+)/g)].map((match) => match[1]))
  ].sort()
  assert.deepEqual(consumedElectronKeys, ['setPaperclipProfessionalView'])
  assert.doesNotMatch(
    script,
    /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB)\b/
  )
  assert.doesNotMatch(
    script,
    /\b(?:companies|projects|issues|agents|runs|sessions|skills|approvals|costs)\s*=\s*(?:ref|reactive)\s*\(/
  )
  assert.doesNotMatch(script, /\b(?:path|cwd|shell|command|url|token|port|origin|secret)\b\s*:/i)
})

test('keeps the portal overlay transparent so mounted workspace content remains visible', () => {
  const source = fs.readFileSync(hostPath, 'utf8')
  const parsed = parse(source, { filename: hostPath })
  assert.deepEqual(parsed.errors, [])
  assert.equal(parsed.descriptor.styles.length, 1)

  const style = parsed.descriptor.styles[0].content
  assert.match(
    style,
    /\.paperclip-workspace-host__portal\s*\{[^}]*\bbackground\s*:\s*transparent\s*!important\s*;/s,
    'the full-size z-index portal must not inherit the opaque Paperclip root background'
  )
  assert.match(
    style,
    /\.paperclip-workspace-host__portal\s*\{[^}]*\bbackground-color\s*:\s*transparent\s*!important\s*;/s,
    'the portal must also override Paperclip theme background-color rules'
  )
  assert.match(
    style,
    /\.paperclip-workspace-host__portal\s*\{[^}]*z-index\s*:\s*var\(--gh-z-modal, 350\)/s,
    'Paperclip dialogs and popovers must render above the bottom-right host mode switch'
  )
  assert.match(
    style,
    /\.paperclip-workspace-host__progress\s*\{[^}]*z-index\s*:\s*var\(--gh-z-toast, 450\)/s,
    'loading feedback must remain visible while Paperclip initializes its portal root'
  )
  assert.match(
    style,
    /\.paperclip-workspace-host__diagnostic\s*\{[^}]*z-index\s*:\s*var\(--gh-z-toast, 450\)/s,
    'retry diagnostics must remain visible above the Paperclip portal root'
  )
})

test('anchors the Arco workspace mode switch at bottom-right using semantic host tokens', () => {
  const source = fs.readFileSync(hostPath, 'utf8')
  const parsed = parse(source, { filename: hostPath })
  assert.deepEqual(parsed.errors, [])

  const template = parsed.descriptor.template.content
  const script = parsed.descriptor.scriptSetup.content
  const style = parsed.descriptor.styles[0].content
  const switchRule =
    style.match(/\.paperclip-workspace-host__mode-switch\s*\{([^}]*)\}/s)?.[1] ?? ''

  assert.match(
    template,
    /<RadioGroup[\s\S]*type=["']button["'][\s\S]*:model-value=["']workspaceMode["']/
  )
  assert.match(template, /<Radio value=["']simple["']/)
  assert.match(
    template,
    /<Radio value=["']professional["'][^>]*:disabled=["']state !== 'ready'["']/
  )
  assert.match(template, /<Radio value=["']canvas["']/)
  assert.match(script, /from\s+['"]@arco-design\/web-vue['"]/)
  assert.match(script, /@arco-design\/web-vue\/es\/radio\/style\/css\.js/)
  assert.match(switchRule, /bottom\s*:\s*max\(12px, env\(safe-area-inset-bottom\)\)/)
  assert.match(switchRule, /right\s*:\s*16px/)
  assert.doesNotMatch(switchRule, /\btop\s*:/)
  assert.match(
    switchRule,
    /background\s*:\s*color-mix\(in oklch, var\(--gh-bg-1\) 94%, transparent\)/
  )
  assert.match(switchRule, /border\s*:\s*1px solid var\(--gh-border-subtle\)/)
  assert.doesNotMatch(switchRule, /surface-variant/)
  assert.match(style, /:deep\(\.arco-radio-group-button\)/)
  assert.match(style, /:deep\(\.arco-radio-button\.arco-radio-checked\)/)
  assert.doesNotMatch(style, /button\[data-active='true'\]/)
  assert.match(
    style,
    /\.paperclip-workspace-host__surface--professional\s*\{[^}]*inset\s*:\s*0 0 56px\s*;/s,
    'the native professional surface must reserve the lower host strip for the renderer-owned switch'
  )
})

test('shows bounded progress and retry while the upstream empty state owns first-use guidance', () => {
  const source = fs.readFileSync(hostPath, 'utf8')
  const parsed = parse(source, { filename: hostPath })
  assert.deepEqual(parsed.errors, [])

  const template = parsed.descriptor.template.content
  const script = parsed.descriptor.scriptSetup.content
  assert.match(template, /data-paperclip-native-progress/)
  assert.match(template, /agent\.paperclipHost\.stageRuntime/)
  assert.match(template, /agent\.paperclipHost\.stageWorkspace/)
  assert.match(template, /agent\.paperclipHost\.stageBoard/)
  assert.match(template, /data-paperclip-retry[^>]*@click=["']retryWorkspace["']/)
  assert.doesNotMatch(template, /data-paperclip-onboarding/)
  assert.doesNotMatch(template, /agent\.paperclipHost\.onboarding/)
  assert.doesNotMatch(template, /新建任务|创建任务|New task/i)

  assert.match(script, /const\s+LOADING_STAGE_DELAYS_MS\s*=\s*Object\.freeze\(\[1200,\s*3200\]\)/)
  assert.match(script, /const\s+loadingStage\s*=\s*ref\(['"]runtime['"]\)/)
  assert.doesNotMatch(script, /onboardingDismissed/)
  assert.match(
    script,
    /async\s+function\s+retryWorkspace\s*\(\s*\)[\s\S]*mountStarted\.value\s*=\s*false[\s\S]*await\s+mountWorkspace\s*\(\s*\)/
  )
  assert.doesNotMatch(script, /localStorage|sessionStorage/)
})

test('inherits the active GitHave theme without hard-coded dark loading chrome', () => {
  const source = fs.readFileSync(hostPath, 'utf8')
  const parsed = parse(source, { filename: hostPath })
  assert.deepEqual(parsed.errors, [])

  const style = parsed.descriptor.styles[0].content
  assert.match(
    style,
    /\.paperclip-workspace-host\s*\{[^}]*color\s*:\s*rgb\(var\(--v-theme-on-surface\)\)/s
  )
  assert.match(
    style,
    /\.paperclip-workspace-host\s*\{[^}]*background\s*:\s*rgb\(var\(--v-theme-surface\)\)/s
  )
  assert.match(
    style,
    /\.paperclip-workspace-host__progress\s*\{[^}]*background\s*:\s*rgb\(var\(--v-theme-surface\)\)/s
  )
  assert.match(
    style,
    /\.paperclip-workspace-host__progress\s*\{[^}]*color\s*:\s*rgb\(var\(--v-theme-on-surface\)\)/s
  )
  assert.doesNotMatch(style, /#10141c|#171b24|#e8edf7|#778196|#dfe7f5|#8f9bb0|#353c4b/)

  const mainLayout = fs.readFileSync(
    path.join(repositoryRoot, 'src/renderer/src/components/MainLayout.vue'),
    'utf8'
  )
  assert.match(
    mainLayout,
    /<component[\s\S]*?:theme=["']isDark\s*\?\s*['"]dark['"]\s*:\s*['"]light['"]["'][\s\S]*?@host-intent=["']handlePaperclipHostIntent["']/,
    "the router component must pass GitHave's active theme into the closed lifecycle enum"
  )
})
