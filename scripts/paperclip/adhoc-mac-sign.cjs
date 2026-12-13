const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function fail(message, result, appPath) {
  const diagnostic = [result?.stdout, result?.stderr]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join('\n')
    .replaceAll(appPath, '<app>')
    .trim()
    .slice(-4096)
  const error = new Error(diagnostic.length === 0 ? message : `${message}: ${diagnostic}`)
  error.code = 'LOCAL_MAC_ADHOC_SIGN_FAILED'
  throw error
}

function runCodesign(args, appPath) {
  const result = spawnSync('/usr/bin/codesign', args, {
    encoding: 'utf8',
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    maxBuffer: 16 * 1024 * 1024,
    shell: false
  })
  if (result.error !== undefined || result.status !== 0 || result.signal !== null) {
    fail('Local ad-hoc codesign failed', result, appPath)
  }
}

module.exports = function adhocMacSign(options) {
  const appPath = options?.app
  if (
    typeof appPath !== 'string' ||
    !path.isAbsolute(appPath) ||
    path.basename(appPath) !== 'GitHave.app'
  ) {
    const error = new Error('Local ad-hoc app identity is invalid')
    error.code = 'LOCAL_MAC_ADHOC_SIGN_FAILED'
    throw error
  }
  const stat = fs.lstatSync(appPath)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    const error = new Error('Local ad-hoc app bundle is invalid')
    error.code = 'LOCAL_MAC_ADHOC_SIGN_FAILED'
    throw error
  }
  runCodesign(['--force', '--deep', '--sign', '-', '--timestamp=none', appPath], appPath)
  runCodesign(['--verify', '--deep', '--strict', appPath], appPath)
}
