const path = require('node:path')
const { promisify } = require('node:util')
const { execFile } = require('node:child_process')
const { signAsync } = require('@electron/osx-sign')
const { Arch } = require('builder-util')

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
    preAutoEntitlements: false,
    platform: 'darwin',
    type: 'distribution',
    optionsForFile: () => ({
      hardenedRuntime: false,
      timestamp: 'none'
    })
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

  // Ad-hoc identities do not share a stable Team ID. Enabling hardened runtime
  // would make dyld Library Validation reject Electron Framework at launch even
  // though static codesign verification succeeds.
  const electronFrameworkPath = path.join(
    appPath,
    'Contents',
    'Frameworks',
    'Electron Framework.framework',
    'Versions',
    'A',
    'Electron Framework'
  )
  for (const signedPath of [appPath, electronFrameworkPath]) {
    const { stderr } = await execFileAsync('/usr/bin/codesign', [
      '-dv',
      '--verbose=5',
      signedPath
    ])
    if (/\bflags=.*\bruntime\b/.test(stderr)) {
      throw new Error(`Unexpected hardened runtime in ad-hoc signature: ${signedPath}`)
    }
  }

  // A strict signature check does not exercise dyld Library Validation. Run the
  // native-architecture Electron executable as Node so Framework loading is
  // proven without opening a GUI window.
  const packagedArch = Arch[context.arch]
  if (packagedArch === process.arch) {
    const executablePath = path.join(appPath, 'Contents', 'MacOS', productFilename)
    const { stdout } = await execFileAsync(
      executablePath,
      ['-e', "process.stdout.write('runtime-smoke-ok')"],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        timeout: 30_000
      }
    )
    if (stdout !== 'runtime-smoke-ok') {
      throw new Error(`Electron runtime smoke failed for ${packagedArch}: ${stdout}`)
    }
  }
}

exports.default = adhocSignMac
exports.adhocSignMac = adhocSignMac
