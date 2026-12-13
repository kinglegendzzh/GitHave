import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import * as tar from 'tar'
import { portalRequest, installPortalIndex } from '../../src/main/lib/portalTransfer.js'

const source = {
  github: 'https://github.com/ZetaZeroHub/FlashMemory',
  route: 'import',
  filename: 'FlashMemory.gitgo.tar.gz',
  download: '/api/v1/file/download?remote_path=%2Frepositories%2Fa.tar.gz'
}

test('import and clone keep identity without passing web credentials', () => {
  for (const route of ['clone', 'import']) {
    const data = portalRequest({ ...source, route, token: 'example', raw: 'example' })
    assert.equal(data.repo, 'FlashMemory')
    assert.equal(data.owner, 'ZetaZeroHub')
    assert.equal(data.token, undefined)
    assert.equal(data.raw, undefined)
    assert.equal(data.download, route === 'import' ? source.download : undefined)
  }
})

test('missing, mismatched or untrusted sources do not create a request', () => {
  for (const delta of [
    { github: '' },
    { github: 'https://example.org/ZetaZeroHub/FlashMemory' },
    { repo: 'other' },
    { filename: 'folder/file.tar.gz' },
    { download: '/api/v1/file/download' },
    { download: 'https://example.org/file.tar.gz' },
    { branch: '-invalid' }
  ])
    assert.equal(portalRequest({ ...source, ...delta }), null)
})

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-transfer-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const [repo, incoming, backup, archive] = [
    'repository',
    'incoming',
    'backups',
    'index.tar.gz'
  ].map((part) => path.join(root, part))
  for (const [dir, text] of [
    [repo, 'prior'],
    [incoming, 'new']
  ]) {
    await fs.mkdir(path.join(dir, '.gitgo'), { recursive: true })
    await fs.writeFile(path.join(dir, '.gitgo', 'info.json'), text)
  }
  return { repo, incoming, backup, archive }
}

test('a GitHave index replaces its own directory and keeps a recoverable copy', async (t) => {
  const { repo, incoming, backup, archive } = await fixture(t)
  await tar.create({ cwd: incoming, gzip: true, file: archive }, ['.gitgo'])
  const saved = await installPortalIndex(archive, repo, backup)
  assert.equal(await fs.readFile(path.join(saved, 'info.json'), 'utf8'), 'prior')
  assert.equal(await fs.readFile(path.join(repo, '.gitgo', 'info.json'), 'utf8'), 'new')
  assert.deepEqual(await fs.readdir(repo), ['.gitgo'])
})

test('a different archive leaves the prior index and checkout intact', async (t) => {
  const { repo, incoming, backup, archive } = await fixture(t)
  await fs.writeFile(path.join(incoming, 'README.md'), 'plain project')
  await tar.create({ cwd: incoming, gzip: true, file: archive }, ['.gitgo', 'README.md'])
  await assert.rejects(installPortalIndex(archive, repo, backup), /索引包/)
  assert.equal(await fs.readFile(path.join(repo, '.gitgo', 'info.json'), 'utf8'), 'prior')
  assert.deepEqual(await fs.readdir(repo), ['.gitgo'])
})
