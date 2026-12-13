import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const {
  buildInternalIdeLocation,
  classifyNavigation,
  classifyWindowOpen
} = require(path.join(repositoryRoot, 'src/main/security/windowPolicy.js'))

const platformDocuments = Object.freeze({
  darwin: 'file:///Applications/GitHave.app/Contents/Resources/app.asar/out/renderer/index.html',
  linux: 'file:///opt/githave/resources/app.asar/out/renderer/index.html',
  win32: 'file:///C:/Program%20Files/GitHave/resources/app.asar/out/renderer/index.html'
})

function context(platform, mode) {
  return {
    appDocumentUrl: platformDocuments[platform],
    devServerUrl: 'http://127.0.0.1:5173/',
    mode,
    platform
  }
}

function classify(classifier, platform, mode, candidateUrl) {
  return classifier({ ...context(platform, mode), candidateUrl })
}

for (const platform of ['darwin', 'win32', 'linux']) {
  test(`${platform}: production allows only the fixed app file document`, () => {
    const fixedDocument = platformDocuments[platform]
    assert.deepEqual(classify(classifyNavigation, platform, 'production', fixedDocument), {
      action: 'allow'
    })
    assert.deepEqual(classify(classifyNavigation, platform, 'production', `${fixedDocument}#/ide`), {
      action: 'allow'
    })
    assert.deepEqual(
      classify(classifyNavigation, platform, 'production', fixedDocument.replace('index.html', 'other.html')),
      { action: 'deny' }
    )
    assert.deepEqual(
      classify(classifyNavigation, platform, 'production', 'file:///etc/passwd#/ide'),
      { action: 'deny' }
    )
  })

  test(`${platform}: development compares the exact origin and renderer path`, () => {
    assert.deepEqual(
      classify(classifyNavigation, platform, 'development', 'http://127.0.0.1:5173/'),
      { action: 'allow' }
    )
    assert.deepEqual(
      classify(classifyNavigation, platform, 'development', 'http://127.0.0.1:5173/#/ide'),
      { action: 'allow' }
    )
    assert.deepEqual(
      classify(classifyNavigation, platform, 'development', 'http://127.0.0.1:5173/not-renderer'),
      { action: 'open-external', url: 'http://127.0.0.1:5173/not-renderer' }
    )
    assert.notEqual(
      classify(classifyNavigation, platform, 'development', 'http://127.0.0.1:51730/#/ide').action,
      'allow'
    )
    assert.notEqual(
      classify(classifyNavigation, platform, 'development', 'http://127.0.0.1.evil:5173/#/ide').action,
      'allow'
    )
  })

  for (const mode of ['development', 'production']) {
    test(`${platform}/${mode}: external URLs leave the preload window`, () => {
      for (const candidateUrl of [
        'http://example.com/docs',
        'https://example.com/docs?q=1#section',
        'mailto:team@example.com'
      ]) {
        const navigation = classify(classifyNavigation, platform, mode, candidateUrl)
        const windowOpen = classify(classifyWindowOpen, platform, mode, candidateUrl)
        assert.equal(navigation.action, 'open-external')
        assert.equal(windowOpen.action, 'open-external')
        for (const result of [navigation, windowOpen]) {
          assert.equal(Object.hasOwn(result, 'browserWindow'), false)
          assert.equal(Object.hasOwn(result, 'preload'), false)
          assert.equal(Object.hasOwn(result, 'webPreferences'), false)
        }
      }
    })

    test(`${platform}/${mode}: credentials, malformed URLs, and dangerous schemes fail closed`, () => {
      for (const candidateUrl of [
        'https://user:secret@example.com/',
        'http://user:secret@127.0.0.1:5173/',
        'mailto:team@example.com%0A--bcc:attacker@example.com',
        'javascript:globalThis.electron.invoke("execute-command")',
        'data:text/html,<script>alert(1)</script>',
        'ftp://example.com/archive',
        'ws://127.0.0.1:5173/',
        'http://[::1',
        'not a url',
        ''
      ]) {
        assert.deepEqual(classify(classifyNavigation, platform, mode, candidateUrl), {
          action: 'deny'
        })
        assert.deepEqual(classify(classifyWindowOpen, platform, mode, candidateUrl), {
          action: 'deny'
        })
      }
    })
  }

  test(`${platform}: internal IDE location is constructed from one closed route ID`, () => {
    assert.deepEqual(
      buildInternalIdeLocation({ ...context(platform, 'development'), routeId: 'ide' }),
      { action: 'load-internal', url: 'http://127.0.0.1:5173/#/ide' }
    )
    assert.deepEqual(
      buildInternalIdeLocation({ ...context(platform, 'production'), routeId: 'ide' }),
      { action: 'load-internal', url: `${platformDocuments[platform]}#/ide` }
    )

    for (const routeId of [
      'https://example.com/#/ide',
      '/ide',
      'ide/../../settings',
      'ide?rootPath=/tmp',
      ''
    ]) {
      assert.throws(() => buildInternalIdeLocation({
        ...context(platform, 'production'),
        routeId
      }))
    }
    assert.throws(() => buildInternalIdeLocation({
      ...context(platform, 'production'),
      filePath: '/tmp/project',
      routeId: 'ide'
    }))
  })

  test(`${platform}: window.open never creates an internal preload window`, () => {
    const mode = 'development'
    for (const candidateUrl of [
      'http://127.0.0.1:5173/',
      'http://127.0.0.1:5173/#/ide',
      platformDocuments[platform],
      `${platformDocuments[platform]}#/ide`
    ]) {
      assert.deepEqual(classify(classifyWindowOpen, platform, mode, candidateUrl), {
        action: 'deny'
      })
    }
  })
}
