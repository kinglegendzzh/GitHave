import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  buildGitHubReleaseAssetUrl,
  downloadMacDmg,
  selectMacDmgAsset,
  verifyFileSha512
} from '../../src/main/lib/macManualUpdater.js'

function sha512(data) {
  return crypto.createHash('sha512').update(data).digest('base64')
}

function updateInfoFor(data) {
  return {
    version: '2.0.0',
    files: [
      {
        url: 'GitHave-2.0.0-x64.dmg',
        sha512: sha512(data),
        size: data.length
      },
      {
        url: 'GitHave-2.0.0-arm64.dmg',
        sha512: sha512(data),
        size: data.length
      },
      {
        url: 'GitHave-2.0.0-arm64-mac.zip',
        sha512: sha512(data),
        size: data.length
      }
    ]
  }
}

test('根据 Mac 架构选择 DMG 而不是 Squirrel ZIP', () => {
  const info = updateInfoFor(Buffer.from('fixture'))
  assert.equal(selectMacDmgAsset(info, 'arm64').fileName, 'GitHave-2.0.0-arm64.dmg')
  assert.equal(selectMacDmgAsset(info, 'x64').fileName, 'GitHave-2.0.0-x64.dmg')
})

test('生成固定版本 GitHub Release 资产地址', () => {
  assert.equal(
    buildGitHubReleaseAssetUrl({
      version: '2.0.0',
      fileName: 'GitHave-2.0.0-arm64.dmg'
    }),
    'https://github.com/kinglegendzzh/GitHave/releases/download/v2.0.0/GitHave-2.0.0-arm64.dmg'
  )
})

test('下载 DMG、校验 SHA-512 并复用已完成文件', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'githave-mac-updater-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const payload = Buffer.from('signed-by-hash-not-apple')
  const info = updateInfoFor(payload)
  let requests = 0
  const netFetch = async () => {
    requests += 1
    return new Response(payload, {
      status: 200,
      headers: { 'content-length': String(payload.length) }
    })
  }

  const first = await downloadMacDmg({
    updateInfo: info,
    arch: 'arm64',
    downloadsDir: root,
    netFetch,
    logger: { warn() {} }
  })
  assert.equal(first.reused, false)
  assert.equal(requests, 1)
  assert.equal(await fs.readFile(first.filePath, 'utf8'), payload.toString())
  assert.equal(await verifyFileSha512(first.filePath, sha512(payload)), true)

  const second = await downloadMacDmg({
    updateInfo: info,
    arch: 'arm64',
    downloadsDir: root,
    netFetch,
    logger: { warn() {} }
  })
  assert.equal(second.reused, true)
  assert.equal(requests, 1)
})

test('哈希不匹配时删除临时文件并拒绝安装', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'githave-mac-updater-bad-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const expected = Buffer.from('expected')
  const actual = Buffer.from('tampered')
  const info = updateInfoFor(expected)

  await assert.rejects(
    downloadMacDmg({
      updateInfo: info,
      arch: 'x64',
      downloadsDir: root,
      netFetch: async () => new Response(actual, { status: 200 }),
      retries: 1,
      logger: { warn() {} }
    }),
    /SHA-512/
  )
  await assert.rejects(fs.access(path.join(root, 'GitHave-2.0.0-x64.dmg.part')), /ENOENT/)
})
