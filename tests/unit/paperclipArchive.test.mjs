import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const archives = new Map()

// Replay a historical release with exactly the patch files available at that
// date. The verifier still checks the real upstream tree, catalogs and locks.
export function archiveRoot(epoch) {
  assert.ok(Number.isInteger(epoch) && epoch >= 1 && epoch < 30)
  if (archives.has(epoch)) return archives.get(epoch)
  const file = 'vendor/paperclip/source-locks/epoch-' + epoch + '.json'
  const lock = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
  assert.equal(lock.lockEpoch ?? 1, epoch)
  assert.equal(lock.state, 'complete')
  // Node resolves the module URL through /private/var on macOS. Keep argv[1]
  // canonical too so the CLI's main-module check actually executes.
  const dest = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paperclip-history-' + epoch + '-')))
  archives.set(epoch, dest)
  const vendor = 'vendor/paperclip/'
  fs.mkdirSync(path.join(dest, vendor, 'patches'), { recursive: true })
  for (const folder of ['config', 'specs', vendor + 'source-locks']) {
    fs.symlinkSync(path.join(root, folder), path.join(dest, folder), 'junction')
  }
  // The verifier intentionally rejects a symlink at the pristine root.
  fs.cpSync(path.join(root, vendor, 'upstream'), path.join(dest, vendor, 'upstream'), {
    recursive: true,
    verbatimSymlinks: true,
    mode: fs.constants.COPYFILE_FICLONE
  })
  for (const name of ['paperclip.anchor-manifest.json', 'paperclip.source-lock.json']) {
    fs.copyFileSync(path.join(root, vendor, name), path.join(dest, vendor, name))
  }
  for (const patch of lock.patches) {
    assert.match(patch.file, /^vendor\/paperclip\/patches\/[0-9]{4}-[a-z0-9-]+\.patch$/)
    const original = path.join(root, patch.file)
    assert.ok(fs.lstatSync(original).isFile())
    const bytes = fs.readFileSync(original)
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), patch.sha256)
    fs.writeFileSync(path.join(dest, patch.file), bytes, { flag: 'wx' })
  }
  // The CLI resolves its input tree from import.meta.url.
  const cli = 'scripts/paperclip/verify-source-lock.mjs'
  fs.mkdirSync(path.dirname(path.join(dest, cli)), { recursive: true })
  fs.copyFileSync(path.join(root, cli), path.join(dest, cli))
  return dest
}

after(() => {
  for (const dest of archives.values()) fs.rmSync(dest, { recursive: true, force: true })
  archives.clear()
})
