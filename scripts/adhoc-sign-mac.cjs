const path = require('node:path')
const { promisify } = require('node:util')
const { execFile } = require('node:child_process')
const { signAsync } = require('@electron/osx-sign')

const execFileAsync = promisify(execFile)

async function adhocSignMac(context) {
  if (context.electronPlatformName !== 'darwin') return

  const productFilename = context.packager.appInfo.productFilename
  const appPath = path.join(context.appOutDir, `${productFilename}.app`)

  // electron-builder skips the entire bundle-signing pass when no Developer ID
  // identity is available. Explicit ad-hoc signing keeps every nested Electron
  // component and the resource seal internally consistent for manual installs.
  await signAsync({
    app: appPath,
    identity: '-',
    identityValidation: false,
    platform: 'darwin',
    type: 'distribution'
  })

  // Fail the build before DMG/ZIP creation if the bundle is only partially
  // signed (for example, a linker-signed executable without sealed resources).
  await execFileAsync('/usr/bin/codesign', [
    '--verify',
    '--deep',
    '--strict',
    '--verbose=4',
    appPath
  ])
}

exports.default = adhocSignMac
exports.adhocSignMac = adhocSignMac
