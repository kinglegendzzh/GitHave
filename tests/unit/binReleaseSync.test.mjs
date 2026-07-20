import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { syncBundledBin } from '../../src/main/lib/binReleaseSync.js'

const quietLogger = { log() {}, warn() {} }

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'githave-bin-sync-'))
  const sourceBinPath = path.join(root, 'source')
  const userDataPath = path.join(root, 'userData')
  await fs.mkdir(path.join(sourceBinPath, 'static'), { recursive: true })
  await fs.mkdir(path.join(userDataPath, 'static'), { recursive: true })
  await fs.mkdir(path.join(sourceBinPath, 'FAISSService'), { recursive: true })
  await fs.mkdir(path.join(userDataPath, 'FAISSService'), { recursive: true })

  const managed = ['app', 'app.exe', 'bot', 'bot.exe', 'fm', 'fm.exe', 'fm_http', 'fm_http.exe']
  for (const name of managed) {
    await fs.writeFile(path.join(sourceBinPath, name), `v2-${name}`)
    await fs.writeFile(path.join(userDataPath, name), `v1-${name}`)
  }
  await fs.writeFile(path.join(sourceBinPath, 'config.example.yaml'), 'api_token: ""\nmode: v2\n')
  await fs.writeFile(path.join(sourceBinPath, 'fm.example.yaml'), 'engine: faiss\nmode: v2\n')
  await fs.writeFile(path.join(userDataPath, 'config.yaml'), 'mode: v1\n')
  await fs.writeFile(path.join(userDataPath, 'fm.yaml'), 'mode: v1\n')
  await fs.writeFile(path.join(sourceBinPath, 'static', 'new.txt'), 'new-static')
  await fs.writeFile(path.join(userDataPath, 'static', 'stale.txt'), 'stale-static')
  await fs.writeFile(path.join(sourceBinPath, 'FAISSService', 'server.py'), 'v2-faiss')
  await fs.writeFile(path.join(userDataPath, 'FAISSService', 'stale.py'), 'v1-faiss')
  await fs.writeFile(
    path.join(sourceBinPath, '.env'),
    'API_TOKEN=\nAPI_URL=https://api.example.com\n'
  )
  await fs.writeFile(path.join(userDataPath, '.env'), 'OLD_VALUE=1\n')
  await fs.writeFile(path.join(userDataPath, 'app_version.json'), '{"version":"1.0.0"}')
  return { root, sourceBinPath, userDataPath, managed }
}

test('2.0.0 首次启动完整覆盖二进制、配置和 static 目录', async (t) => {
  const data = await fixture()
  t.after(() => fs.rm(data.root, { recursive: true, force: true }))

  const result = await syncBundledBin({
    sourceBinPath: data.sourceBinPath,
    userDataPath: data.userDataPath,
    currentVersion: '2.0.0',
    logger: quietLogger
  })

  assert.equal(result.updated, true)
  for (const name of data.managed) {
    assert.equal(await fs.readFile(path.join(data.userDataPath, name), 'utf8'), `v2-${name}`)
    assert.equal(await fs.readFile(path.join(data.sourceBinPath, name), 'utf8'), `v2-${name}`)
  }
  assert.match(await fs.readFile(path.join(data.userDataPath, 'config.yaml'), 'utf8'), /mode: v2/)
  assert.match(await fs.readFile(path.join(data.userDataPath, 'fm.yaml'), 'utf8'), /mode: v2/)
  assert.equal(
    await fs.readFile(path.join(data.userDataPath, 'static', 'new.txt'), 'utf8'),
    'new-static'
  )
  await assert.rejects(fs.access(path.join(data.userDataPath, 'static', 'stale.txt')))
  assert.equal(
    await fs.readFile(path.join(data.userDataPath, 'FAISSService', 'server.py'), 'utf8'),
    'v2-faiss'
  )
  await assert.rejects(fs.access(path.join(data.userDataPath, 'FAISSService', 'stale.py')))
  assert.match(await fs.readFile(path.join(data.userDataPath, '.env'), 'utf8'), /API_TOKEN=/)
  assert.deepEqual(
    JSON.parse(await fs.readFile(path.join(data.userDataPath, 'app_version.json'))),
    {
      version: '2.0.0'
    }
  )
})

test('同一版本再次启动不会覆盖用户修改后的配置', async (t) => {
  const data = await fixture()
  t.after(() => fs.rm(data.root, { recursive: true, force: true }))

  await fs.writeFile(path.join(data.userDataPath, 'app_version.json'), '{"version":"2.0.0"}')
  await fs.writeFile(path.join(data.userDataPath, 'config.yaml'), 'user: customized\n')
  const result = await syncBundledBin({
    sourceBinPath: data.sourceBinPath,
    userDataPath: data.userDataPath,
    currentVersion: '2.0.0',
    logger: quietLogger
  })

  assert.equal(result.updated, false)
  assert.equal(
    await fs.readFile(path.join(data.userDataPath, 'config.yaml'), 'utf8'),
    'user: customized\n'
  )
})

test('开发环境源目录与目标目录相同时不写版本文件', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'githave-bin-sync-dev-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await fs.writeFile(path.join(root, 'app'), 'development')

  const result = await syncBundledBin({
    sourceBinPath: root,
    userDataPath: root,
    currentVersion: '2.0.0',
    logger: quietLogger
  })

  assert.equal(result.reason, 'source-is-destination')
  await assert.rejects(fs.access(path.join(root, 'app_version.json')))
})
