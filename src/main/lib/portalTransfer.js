import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import * as tar from 'tar'

const sourcePattern =
  /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})$/

export function portalRequest(input) {
  const { route, github, branch, description, isPrivate, download, filename } = input
  const parts = sourcePattern.exec(github)
  if (!parts || /^\.+$/.test(parts[2])) return null
  const [, owner, repo] = parts
  if ((input.owner && input.owner !== owner) || (input.repo && input.repo !== repo)) return null
  if (
    branch &&
    (branch.length > 250 ||
      branch.startsWith('-') ||
      branch.includes('..') ||
      /[\s~^:?*[\\]/.test(branch))
  )
    return null
  const common = { route, github, owner, repo, branch, description, isPrivate }
  if (route === 'clone') return common
  if (route !== 'import' || !filename || !/^[^/\\:\p{Cc}]{1,240}\.tar\.gz$/iu.test(filename)) {
    return null
  }
  if (!download?.startsWith('/api/v1/file/download?')) return null
  const params = new URLSearchParams(download.split('?').slice(1).join('?'))
  const remote = params.get('remote_path')
  if (!remote || /[\p{Cc}\\]/u.test(remote) || remote.split('/').includes('..')) return null
  const query = new URLSearchParams({ remote_path: remote })
  return { ...common, filename, download: '/api/v1/file/download?' + query.toString() }
}

function indexEntry(name, entry) {
  const parts = name.replace(/^\.\//, '').replace(/\/$/, '').split('/')
  return (
    parts[0] === '.gitgo' &&
    parts.every((part) => part && part !== '..' && part !== '.' && !/[\\:\p{Cc}]/u.test(part)) &&
    (entry.type === 'File' || entry.type === 'Directory')
  )
}

export async function installPortalIndex(
  archive,
  checkout,
  backupRoot,
  verifyBranch = async () => {}
) {
  const root = await fs.realpath(checkout)
  const target = path.join(root, '.gitgo')
  const staging = await fs.mkdtemp(path.join(root, '.githave-import-'))
  let backup = ''
  try {
    let files = 0
    let invalid = false
    let bytes = 0
    await tar.extract({
      file: archive,
      cwd: staging,
      strict: true,
      preservePaths: false,
      filter(name, entry) {
        bytes += entry.size || 0
        if (invalid || !indexEntry(name, entry) || bytes > 4 * 1024 ** 3 || files >= 100000) {
          invalid = true
          return false
        }
        if (entry.type === 'File') files++
        return true
      }
    })
    if (invalid || !files) throw new Error('索引包内容无效，原索引未改变')
    await verifyBranch()
    const prior = await fs.lstat(target).catch((error) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (prior) {
      if (!prior.isDirectory()) throw new Error('索引位置不是目录')
      await fs.mkdir(backupRoot, { recursive: true, mode: 0o700 })
      const saved = await fs.mkdtemp(path.join(backupRoot, 'index-'))
      backup = path.join(saved, '.gitgo')
      try {
        await fs.rename(target, backup)
      } catch (error) {
        if (error.code !== 'EXDEV') throw error
        throw new Error('索引位于外部卷，请先备份并移走原索引后重试')
      }
    }
    try {
      await fs.rename(path.join(staging, '.gitgo'), target)
    } catch (error) {
      if (backup) await fs.rename(backup, target)
      throw error
    }
    return backup
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}

// The renderer can select a registered checkout, never supply an extraction path.
export function createPortalImports({ lookup, tmpdir, backups, readBranch, now = Date.now }) {
  const tickets = new Map()
  const active = new Set()

  function issue({ github, branch }, senderId) {
    const id = randomUUID()
    while (tickets.size >= 16) tickets.delete(tickets.keys().next().value)
    tickets.set(id, { github, branch, senderId, expires: now() + 30 * 60 * 1000 })
    return id
  }

  async function install(id, repoId, senderId) {
    const ticket = tickets.get(id)
    if (!ticket || ticket.senderId !== senderId || now() >= ticket.expires) {
      throw new Error('导入请求无效或已过期，请从门户重新打开')
    }
    tickets.delete(id)
    if (typeof repoId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(repoId)) {
      throw new Error('仓库编号无效')
    }
    const repo = await lookup(repoId)
    const expected = createHash('sha256').update(ticket.github).digest('hex')
    if (repo.repoId !== repoId || repo.remoteFingerprint !== expected) {
      throw new Error('所选仓库与索引来源不一致')
    }
    if (active.has(repo.root)) throw new Error('此仓库正在导入索引')
    active.add(repo.root)
    try {
      const file = path.join(tmpdir, 'githave-' + id + '.tar.gz')
      const stat = await fs.lstat(file)
      if (!stat.isFile() || stat.nlink !== 1) throw new Error('下载文件无效')
      const verifyBranch = async () => {
        if (ticket.branch && (await readBranch(repo.root)) !== ticket.branch) {
          throw new Error('当前分支与索引不一致，请切换到目标分支后重试')
        }
      }
      await verifyBranch()
      return await installPortalIndex(file, repo.root, backups(), verifyBranch)
    } finally {
      active.delete(repo.root)
    }
  }

  return { issue, install }
}
