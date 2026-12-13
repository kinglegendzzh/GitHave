import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

test('startup ships three concise launch scenes and chooses one before the window is exposed', async () => {
  const [html, entry, motion, css, artCss] = await Promise.all([
    fs.readFile('src/renderer/startup.html', 'utf8'),
    fs.readFile('src/renderer/src/startup/main.js', 'utf8'),
    fs.readFile('src/renderer/src/startup/artStartup.js', 'utf8'),
    fs.readFile('src/renderer/src/startup/startup.css', 'utf8'),
    fs.readFile('src/renderer/src/startup/startupArt.css', 'utf8')
  ])

  const head = html.slice(0, html.indexOf('</head>'))
  assert.match(head, /href="\/src\/startup\/startup\.css"/)
  assert.match(head, /href="\/src\/startup\/startupArt\.css"/)
  assert.deepEqual(
    [...html.matchAll(/data-scene="([ABC])"/g)].map((match) => match[1]),
    ['A', 'B', 'C']
  )
  assert.match(html, /startup-scene--repository-seal/)
  assert.match(html, /startup-scene--module-flip/)
  assert.match(html, /startup-scene--command-press/)
  assert.equal([...html.matchAll(/class="startup-brand-emblem"/g)].length, 3)
  assert.equal([...html.matchAll(/src="\/src\/assets\/banner_v3_low\.png"/g)].length, 3)
  assert.match(html, /class="startup-brand-loader"/)
  assert.equal([...html.matchAll(/data-loading-dot/g)].length, 3)
  assert.doesNotMatch(html, /mondrian|press-scanner|fold-panel|finger|hand/i)
  assert.doesNotMatch(html, /01\s*\/\s*04|brand-index|stage-track|art-startup__caption/)
  assert.doesNotMatch(html, /代码\s*[·•]\s*结构|PRESS TO BUILD|<h1|<h2|<p(?:\s|>)/)
  assert.match(html, /id="stage-label" class="visually-hidden">正在启动<\/span>/)
  assert.doesNotMatch(html, /repository-pulse|repository-fallback/)
  assert.doesNotMatch(html, /https?:\/\//)
  assert.doesNotMatch(entry, /import ['"].*\.css['"]/)
  assert.match(entry, /new URLSearchParams\(globalThis\.location\.search\)/)
  assert.match(entry, /normalizeStartupVariant/)
  assert.match(entry, /artRoot\.dataset\.variant = startupVariant/)
  assert.match(motion, /STARTUP_VARIANTS = Object\.freeze\(\['A', 'B', 'C'\]\)/)
  assert.doesNotMatch(
    entry + motion,
    /localStorage|githave\.startup\.last-variant|chooseStartupVariant/
  )
  assert.doesNotMatch(entry + motion, /artStyle|artVariant|readStartupAppearance|repositoryPulse/)
  assert.match(entry, /githaveStartup[\s\S]*onStageChange/)
  assert.match(motion, /import\('animejs'\)/)
  assert.match(motion, /cubicBezier\(0\.16,\s*1,\s*0\.3,\s*1\)/)
  assert.match(motion, /cubicBezier\(0\.55,\s*0,\s*1,\s*0\.45\)/)
  assert.match(motion, /repository-seal|module-flip|command-press/)
  assert.doesNotMatch(motion, /inOut\(3\)|alternate:\s*true|mondrian|press-scanner|fold-panel/)
  assert.match(css + artCss, /prefers-reduced-motion:\s*reduce/)
  assert.match(artCss, /@keyframes startup-loading-dot/)
  assert.doesNotMatch(artCss, /@keyframes startup-logo-reveal|clip-path:\s*inset\(0 100%/)
  assert.match(artCss, /\.startup-scene--repository-seal/)
  assert.match(artCss, /\.startup-scene--module-flip/)
  assert.match(artCss, /\.startup-scene--command-press/)
  assert.match(artCss, /border:\s*5px solid var\(--startup-ink\)/)
  assert.match(artCss, /box-shadow:\s*12px 12px 0 var\(--startup-orange\)/)
  assert.match(artCss, /#07104f/)
  assert.match(artCss, /#ff5c35/)
  assert.match(css, /scrollbar-width:\s*none/)
  assert.match(css, /::-webkit-scrollbar/)
  assert.match(css, /\.startup-shell\s*\{[\s\S]*?border:\s*0/)
})

test('development startup CSP permits local Vite styles without weakening scripts', async () => {
  const html = await fs.readFile('src/renderer/startup.html', 'utf8')
  assert.match(html, /script-src 'self';/)
  assert.match(html, /style-src 'self' 'unsafe-inline';/)
  assert.doesNotMatch(html, /script-src[^;]*unsafe-inline/)
  assert.match(html, /connect-src 'none';/)
})

test('truthful startup copy remains available to assistive technology only', async () => {
  const [html, entry] = await Promise.all([
    fs.readFile('src/renderer/startup.html', 'utf8'),
    fs.readFile('src/renderer/src/startup/main.js', 'utf8')
  ])

  assert.doesNotMatch(html, />\s*(?:Repository|Workspace|Initializing|Loading)[^<]*</i)
  assert.match(html, /class="visually-hidden"/)
  assert.match(entry, /准备资源/)
  assert.match(entry, /载入环境/)
  assert.match(entry, /打开工作区/)
})

test('main process owns a truthful two-window startup without appearance queries', async () => {
  const source = await fs.readFile('src/main/index.js', 'utf8')
  const startupWindowSource = source.slice(
    source.indexOf('async function createStartupWindow()'),
    source.indexOf('async function createMainWindow()')
  )

  assert.match(source, /import \{ StartupCoordinator \}/)
  assert.match(source, /import \{ StartupVariantStore \}/)
  assert.match(source, /STARTUP_STAGES/)
  assert.match(source, /async function createStartupWindow\(\)/)
  assert.match(source, /new StartupVariantStore/)
  assert.match(source, /startup-variant\.json/)
  assert.match(source, /searchParams\.set\(['"]variant['"], startupVariant\)/)
  assert.match(source, /loadFile\(startupPath,\s*\{\s*query:\s*\{\s*variant:\s*startupVariant/)
  assert.match(source, /backgroundColor:\s*'#f5edcf'/)
  assert.match(startupWindowSource, /frame:\s*false/)
  assert.match(startupWindowSource, /thickFrame:\s*false/)
  assert.match(startupWindowSource, /roundedCorners:\s*false/)
  assert.match(startupWindowSource, /hasShadow:\s*false/)
  assert.match(startupWindowSource, /startupWindow\.removeMenu\(\)/)
  assert.doesNotMatch(startupWindowSource, /titleBarStyle|hiddenInset/)
  assert.match(source, /STARTUP_STAGES\.RESOURCES[\s\S]*initializeUserDataBin\(\)/)
  assert.match(source, /STARTUP_STAGES\.ENVIRONMENT[\s\S]*initPaths\(\)[\s\S]*initBrewPath\(\)/)
  assert.match(source, /STARTUP_STAGES\.WORKSPACE[\s\S]*loadMainInterface/)
  assert.match(source, /renderer['"], ['"]startup\.html/)
  assert.match(source, /STARTUP_CHANNELS\.RETRY/)
  assert.match(source, /retriesRemaining = 1/)
  assert.match(source, /retryableOnFailure: false/)
  assert.doesNotMatch(source, /artStyle|artVariant|appearance-preferences|createAppearanceQuery/)
})

test('build wiring contains both startup entries and no retired visual resources', async () => {
  const [config, builder] = await Promise.all([
    fs.readFile('electron.vite.config.mjs', 'utf8'),
    fs.readFile('electron-builder.yml', 'utf8')
  ])

  await Promise.all([
    assert.rejects(fs.access('src/renderer/skeleton.html'), { code: 'ENOENT' }),
    assert.rejects(fs.access('src/renderer/src/startup/repositoryPulse.js'), { code: 'ENOENT' }),
    assert.rejects(fs.access('src/renderer/src/startup/repositoryGraphModel.js'), {
      code: 'ENOENT'
    })
  ])
  assert.match(config, /startup:\s*resolve\('src\/preload\/startup\.js'\)/)
  assert.match(config, /startup:\s*resolve\('src\/renderer\/startup\.html'\)/)
  assert.doesNotMatch(builder, /skeleton\.html/)
})
