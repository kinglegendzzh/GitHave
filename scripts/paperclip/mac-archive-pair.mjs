import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import yauzl from 'yauzl'

function reject(code) {
  throw Object.assign(new Error(code), { code })
}

export async function digestStream(stream, expectedSize) {
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > expectedSize) reject('MAC_PAIR_SIZE_MISMATCH')
    hash.update(chunk)
  }
  if (size !== expectedSize) reject('MAC_PAIR_SIZE_MISMATCH')
  return hash.digest('hex')
}

async function scanApp(appRoot) {
  if (!fs.lstatSync(appRoot).isDirectory()) reject('MAC_PAIR_APP_INVALID')
  const root = fs.realpathSync(appRoot)
  const files = new Map()
  const directories = new Set(['GitHave.app'])
  const visit = async (directory, prefix) => {
    for (const name of fs.readdirSync(directory)) {
      if (/^(?:\.env(?:\..*)?|secrets|.*\.(?:pem|key|p12|pfx))$/iu.test(name)) {
        reject('MAC_PAIR_RESTRICTED_ENTRY')
      }
      const key = (prefix + '/' + name).normalize('NFC')
      if (files.has(key) || directories.has(key)) reject('MAC_PAIR_DUPLICATE_ENTRY')
      const file = path.join(directory, name)
      const stat = fs.lstatSync(file)
      if (stat.isDirectory()) {
        directories.add(key)
        await visit(file, key)
      } else if (stat.isSymbolicLink()) {
        const link = fs.readlinkSync(file)
        if (
          path.isAbsolute(link) ||
          !path.resolve(directory, link).startsWith(root + path.sep) ||
          !fs.realpathSync(file).startsWith(root + path.sep)
        ) {
          reject('MAC_PAIR_LINK_ESCAPE')
        }
        files.set(key, {
          type: 0o120000,
          executable: 0,
          size: Buffer.byteLength(link),
          digest: createHash('sha256').update(link).digest('hex')
        })
      } else if (stat.isFile()) {
        files.set(key, {
          type: 0o100000,
          executable: stat.mode & 0o111,
          size: stat.size,
          digest: await digestStream(fs.createReadStream(file), stat.size)
        })
      } else {
        reject('MAC_PAIR_SPECIAL_FILE')
      }
    }
  }
  await visit(root, 'GitHave.app')
  return { files, directories }
}

async function checkEntry(zip, entry, expected, seen) {
  const isDirectory = entry.fileName.endsWith('/')
  const key = (isDirectory ? entry.fileName.slice(0, -1) : entry.fileName).normalize('NFC')
  if (
    entry.isEncrypted() ||
    seen.has(key) ||
    key.includes('\0') ||
    key.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    reject('MAC_PAIR_INVALID_ENTRY')
  }
  seen.add(key)
  const mode = entry.externalFileAttributes >>> 16
  if (isDirectory) {
    if (
      !expected.directories.has(key) ||
      entry.uncompressedSize ||
      (mode & 0o170000) !== 0o040000
    ) {
      reject('MAC_PAIR_DIRECTORY_MISMATCH')
    }
    return
  }
  const item = expected.files.get(key)
  if (
    !item ||
    item.type !== (mode & 0o170000) ||
    (item.type === 0o100000 && (item.executable !== (mode & 0o111) || (mode & 0o6000) !== 0))
  ) {
    reject('MAC_PAIR_ENTRY_MISMATCH')
  }
  if (entry.uncompressedSize !== item.size) reject('MAC_PAIR_SIZE_MISMATCH')
  const stream = await promisify(zip.openReadStream.bind(zip))(entry)
  if ((await digestStream(stream, item.size)) !== item.digest) reject('MAC_PAIR_CONTENT_MISMATCH')
}

// ZIP entries are streamed once and never materialized as filesystem paths.
export async function compareMacAppAndZip(appRoot, zipPath) {
  const expected = await scanApp(appRoot)
  const runtime = expected.files.get(
    'GitHave.app/Contents/Resources/paperclip-runtime/runtime-manifest.json'
  )
  const executable = expected.files.get('GitHave.app/Contents/MacOS/GitHave')
  if (runtime?.type !== 0o100000 || !executable?.executable) reject('MAC_PAIR_APP_INVALID')
  const zip = await promisify(yauzl.open)(zipPath, {
    lazyEntries: true,
    strictFileNames: true,
    validateEntrySizes: true,
    autoClose: false
  })
  const seen = new Set()
  try {
    await new Promise((resolve, rejectEntry) => {
      zip.once('error', rejectEntry)
      zip.once('end', resolve)
      zip.on('entry', (entry) => {
        checkEntry(zip, entry, expected, seen)
          .then(() => zip.readEntry())
          .catch(rejectEntry)
      })
      zip.readEntry()
    })
  } finally {
    zip.close()
  }
  const hash = createHash('sha256')
  for (const key of [...expected.files.keys()].sort()) {
    if (!seen.has(key)) reject('MAC_PAIR_MISSING_ENTRY')
    hash.update(JSON.stringify([key, expected.files.get(key)]) + '\n')
  }
  return {
    appManifestDigest: hash.digest('hex'),
    fileCount: expected.files.size,
    runtimeManifestDigest: runtime.digest
  }
}
