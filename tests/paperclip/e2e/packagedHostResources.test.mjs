import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const verifierPath = path.join(
  repositoryRoot,
  'scripts/paperclip/verify-packaged-host-resources.mjs'
)
const descriptorPath = process.env.PAPERCLIP_PACKAGED_HOST_DESCRIPTOR

test(
  'installs the actual descriptor and verifies the packaged Main, preload, Vue, world 1001, Sidecar, and Host resources',
  { timeout: 300_000 },
  () => {
    assert.equal(
      typeof descriptorPath === 'string' && path.isAbsolute(descriptorPath),
      true,
      'P7-12A requires an explicit actual packaged artifact descriptor'
    )
    assert.equal(fs.lstatSync(descriptorPath).isFile(), true)

    const child = spawnSync(
      process.execPath,
      [verifierPath, `--artifact-descriptor=${descriptorPath}`],
      {
        cwd: repositoryRoot,
        encoding: 'utf8',
        env: { ...process.env, PAPERCLIP_PACKAGED_HOST_DESCRIPTOR: descriptorPath },
        maxBuffer: 16 * 1024 * 1024,
        shell: false,
        timeout: 280_000
      }
    )

    assert.equal(child.error, undefined)
    assert.equal(child.signal, null)
    assert.equal(child.status, 0, child.stderr || child.stdout)
    const output = child.stdout.trim().split('\n').at(-1)
    const receipt = JSON.parse(output)
    assert.deepEqual(
      {
        collected: receipt.collected,
        evidenceClass: receipt.evidenceClass,
        releaseEligible: receipt.releaseEligible,
        skipped: receipt.skipped,
        status: receipt.status
      },
      {
        collected: 5,
        evidenceClass: 'packaged_actual',
        releaseEligible: false,
        skipped: 0,
        status: 'Verified'
      }
    )
  }
)
