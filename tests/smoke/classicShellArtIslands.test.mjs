import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

test('art mode is renderer-only and leaves the classic shell contract intact', async () => {
  const [mainEntry, app, layout, preload, mainProcess, styleStore, artTheme] = await Promise.all([
    fs.readFile('src/renderer/src/main.js', 'utf8'),
    fs.readFile('src/renderer/src/App.vue', 'utf8'),
    fs.readFile('src/renderer/src/components/MainLayout.vue', 'utf8'),
    fs.readFile('src/preload/index.js', 'utf8'),
    fs.readFile('src/main/index.js', 'utf8'),
    fs.readFile('src/renderer/src/theme/appStyle.js', 'utf8'),
    fs.readFile('src/renderer/src/styles/art-theme.css', 'utf8')
  ])

  assert.match(mainEntry, /import '\.\/styles\/tokens\.css'/)
  assert.match(mainEntry, /import '\.\/styles\/art-theme\.css'/)
  assert.match(mainEntry, /bootstrapAppStyle\(\)[\s\S]*createApp\(App\)/)
  assert.doesNotMatch(app + layout, /ArtStyle|ArtSurface|useArtStyle/)
  assert.doesNotMatch(preload, /githaveAppearance|githave-appearance|getArtStyle|setArtStyle/)
  assert.doesNotMatch(
    mainProcess,
    /ArtStyle|artStyle|artVariant|appearance-preferences|githave-appearance/
  )
  await Promise.all([
    assert.rejects(fs.access('src/main/appearance'), { code: 'ENOENT' }),
    assert.rejects(fs.access('src/renderer/src/art'), { code: 'ENOENT' })
  ])
  assert.match(styleStore, /APP_STYLE_STORAGE_KEY = 'githave\.quick-start-style'/)
  assert.match(styleStore, /root\.dataset\.githaveStyle = style/)
  assert.match(artTheme, /:root\[data-githave-style='art'\]/)
  assert.doesNotMatch(artTheme, /:root:not\(\[data-githave-style='art'\]\)/)
})

test('quick start owns the global style switch while keeping both start experiences', async () => {
  const [router, quickStartHost, quickStart, startup, artTheme] = await Promise.all([
    fs.readFile('src/renderer/src/router/index.js', 'utf8'),
    fs.readFile('src/renderer/src/views3/QuickStart.vue', 'utf8'),
    fs.readFile('src/renderer/src/views3/QuickStartArt.vue', 'utf8'),
    fs.readFile('src/renderer/src/startup/startupArt.css', 'utf8'),
    fs.readFile('src/renderer/src/styles/art-theme.css', 'utf8')
  ])

  assert.match(router, /path:\s*'\/start'[\s\S]*QuickStart\.vue/)
  assert.match(quickStartHost, /QuickStartArt\.vue/)
  assert.match(quickStartHost, /QuickStartTimeline\.vue/)
  assert.match(quickStartHost, /useAppStyle\(\)/)
  assert.match(quickStartHost, /toggleAppStyle/)
  assert.doesNotMatch(quickStartHost, /githaveAppearance|githave-appearance|artStyle/)
  assert.match(quickStart, /--qa-ink:\s*#07104f/)
  assert.match(quickStart, /--qa-orange:\s*#ff6137/)
  assert.match(quickStart, /class="qa-route"/)
  assert.match(quickStart, /import githaveLogo from ['"]\.\.\/assets\/banner_v3_low\.png['"]/)
  assert.match(quickStart, /class="quick-art__brand-core"/)
  assert.match(quickStart, /:src="githaveLogo"/)
  assert.match(quickStart, /@keyframes qa-brand-reveal/)
  assert.doesNotMatch(quickStart, /class="qa-mark"/)
  assert.match(
    quickStart,
    /\.quick-art__section-head--light span\s*\{[\s\S]*?color:\s*var\(--qa-orange\)/
  )
  assert.match(
    quickStart,
    /\.quick-art__section-head--light h2\s*\{[\s\S]*?color:\s*var\(--qa-lilac\)/
  )
  assert.doesNotMatch(quickStart, /from ['"]three['"]|<canvas|background-clip:\s*text/)
  assert.match(startup, /--startup-ink:\s*#07104f/)
  assert.match(artTheme, /\.app-drawer\.v-navigation-drawer/)
  assert.match(artTheme, /\.tabs-toolbar\.dark-toolbar/)
  assert.match(artTheme, /\.mc-v2__header/)
  assert.match(artTheme, /\.commit-review__table-shell/)
})

test('commit review owns vertical scrolling inside the fixed application shell', async () => {
  const source = await fs.readFile('src/renderer/src/views3/CommitHistory.vue', 'utf8')
  const reviewRule = source.match(/\.commit-review\s*\{([\s\S]*?)\n\}/)?.[1] ?? ''

  assert.match(reviewRule, /height:\s*100%/)
  assert.match(reviewRule, /min-height:\s*0/)
  assert.match(reviewRule, /overflow-y:\s*auto/)
  assert.match(reviewRule, /overscroll-behavior-y:\s*contain/)
})

test('art mode gives both Paperclip theme states one readable Arco semantic palette', async () => {
  const artTheme = await fs.readFile('src/renderer/src/styles/art-theme.css', 'utf8')
  const paperclipRule =
    artTheme.match(
      /:root\[data-githave-style='art'\]\s+\.githave-paperclip-root\[data-paperclip-theme='light'\],[\s\S]*?:root\[data-githave-style='art'\]\s+\.githave-paperclip-root\[data-paperclip-theme='dark'\]\s*\{([\s\S]*?)\n\}/
    )?.[1] ?? ''

  assert.match(paperclipRule, /color-scheme:\s*light/)
  assert.match(paperclipRule, /--background:\s*var\(--color-fill-1\)/)
  assert.match(paperclipRule, /--foreground:\s*var\(--color-text-1\)/)
  assert.match(paperclipRule, /--card:\s*var\(--color-bg-1\)/)
  assert.match(paperclipRule, /--card-foreground:\s*var\(--color-text-1\)/)
  assert.match(paperclipRule, /--muted-foreground:\s*var\(--color-text-3\)/)
  assert.match(paperclipRule, /--primary:\s*rgb\(var\(--primary-6\)\)/)
  assert.match(paperclipRule, /--sidebar:\s*var\(--color-bg-2\)/)
  assert.match(paperclipRule, /--sidebar-foreground:\s*var\(--color-text-1\)/)
  assert.match(paperclipRule, /--sidebar-border:\s*var\(--color-border-1\)/)
  assert.doesNotMatch(paperclipRule, /--(?:background|foreground|card|sidebar):\s*var\(--art-/)
})

test('Arco-themed embedded Paperclip sidebar remains readable when upstream children use generic text tokens', async () => {
  const artTheme = await fs.readFile('src/renderer/src/styles/art-theme.css', 'utf8')
  const sidebarRule =
    artTheme.match(
      /:root\[data-githave-style='art'\][\s\S]*?\.githave-paperclip-sidebar\s*\{([\s\S]*?)\n\}/
    )?.[1] ?? ''

  assert.match(sidebarRule, /--foreground:\s*var\(--sidebar-foreground\)/)
  assert.match(sidebarRule, /--muted-foreground:\s*color-mix\([^;]*var\(--sidebar-foreground\)[^;]*\)/)
  assert.match(sidebarRule, /color:\s*var\(--sidebar-foreground\)/)
})
