# Learnings

Corrections, insights, and knowledge gaps captured during development.

## [LRN-20260723-001] best_practice

**Logged**: 2026-07-23T04:27:49Z
**Priority**: high
**Status**: resolved
**Area**: config

### Summary

Electron-builder file globs must explicitly exclude ignored runtime data.

### Details

Git ignore rules protect the repository but do not reliably constrain electron-builder's `files` and `asarUnpack` globs. The broad `bin/FAISSService/**/*` rule included local FAISS logs in the first release candidate even though those logs were ignored by Git. The same risk applied to `bin/static/repo/**`.

### Suggested Action

For every broad packaged directory, add explicit negative globs for runtime data, logs, caches, local repositories, environments, and secrets. Audit the unpacked application before compressing or publishing, and compare every intended managed file byte-for-byte with its source.

### Metadata

- Source: error
- Related Files: electron-builder.yml, tests/smoke/macManualUpdaterWiring.test.mjs
- Tags: electron-builder, release, sensitive-data, gitignore
- Pattern-Key: release.electron_builder_explicit_exclusions
- Recurrence-Count: 1
- First-Seen: 2026-07-23
- Last-Seen: 2026-07-23

### Resolution

- **Resolved**: 2026-07-23T04:27:49Z
- **Commit/PR**: v2.0.0 release commit
- **Notes**: Added explicit exclusions for FAISS runtime data and local static repositories, then verified the rebuilt package contained no matching paths and all 31 managed files matched source bytes.

---

## [LRN-20260723-002] error

**Logged**: 2026-07-23T07:20:00Z
**Priority**: critical
**Status**: resolved
**Area**: release

### Summary

Skipping electron-builder macOS signing can create an invalid half-signed Electron bundle.

### Details

With no valid Developer ID identity and `CSC_IDENTITY_AUTO_DISCOVERY=false`,
electron-builder skipped its bundle-signing pass. The Electron arm64 executable
still carried a linker-generated ad-hoc signature, while the surrounding App
bundle had no sealed resources. The resulting release passed DMG checksum and
archive integrity checks but failed `codesign --verify --deep --strict` with
`code has no resources but signature indicates they must be present`, which
macOS surfaced as “the app is damaged”.

The v1 release was not a valid reference for unsigned distribution: it carried
historical Team Identifier `CK445UF53C`. The regression escaped because the
release checklist verified archive bytes and package contents but did not make
strict App bundle signature verification a build gate.

A first remediation using `@electron/osx-sign` passed strict static verification
but still crashed in dyld before launch. The package defaults hardened runtime
to `true` per file; ad-hoc components have no stable shared Team ID, so Library
Validation rejected Electron Framework with “mapping process and mapped file
have different Team IDs”. A top-level `hardenedRuntime: false` option was silently
ignored because this package only accepts it through `optionsForFile()`.

### Suggested Action

When distributing without a Developer ID, run `@electron/osx-sign` with ad-hoc
identity `-` in an electron-builder `afterPack` hook, then fail the build unless
`codesign --verify --deep --strict` succeeds. Re-verify the App after extracting
each ZIP and mounting each DMG; a valid DMG checksum alone does not validate the
App bundle signature. Configure every signed file with
`optionsForFile: () => ({ hardenedRuntime: false, timestamp: 'none' })`, and run
the native Electron executable with `ELECTRON_RUN_AS_NODE=1` as a dyld/runtime
smoke test. Static `codesign --verify` does not exercise Library Validation.

### Metadata

- Source: error
- Related Files: electron-builder.yml, scripts/adhoc-sign-mac.cjs, tests/unit/macAdhocSigningHook.test.mjs
- Tags: electron-builder, macos, codesign, adhoc, gatekeeper, release
- Pattern-Key: release.macos_adhoc_bundle_seal
- Recurrence-Count: 1
- First-Seen: 2026-07-23
- Last-Seen: 2026-07-23

### Resolution

- **Resolved**: 2026-07-23T07:20:00Z
- **Commit/PR**: emergency v2.0.0 repair commit
- **Notes**: Added an afterPack ad-hoc signing hook, disabled hardened runtime per file, added strict verification plus native Electron runtime smoke, and reproduced the original exit 134 changing to exit 0.

The final distribution check also exposed a separate delivery hazard: after
`gh release upload --clobber`, the Release asset API reported the replacement
digest while the stable public download URL still returned an older CDN-cached
file. Emergency replacements should therefore use a new unique asset filename,
regenerate update metadata to reference it, and validate a fresh public URL
download byte-for-byte and at runtime. If product requirements mandate the
canonical filename, delete the old asset before uploading the replacement,
switch metadata only after every replacement is present, and verify the stable
public URL before removing temporary fallback assets.

---

## [LRN-20260724-003] error

**Logged**: 2026-07-24T07:35:00Z
**Priority**: critical
**Status**: resolved
**Area**: updater

### Summary

Electron updater installation must bypass normal close-to-tray and exit-confirmation handlers.

### Details

The Windows update action called `autoUpdater.quitAndInstall()`, but the app's
normal `close` handler always prevented window closure and hid it to the tray,
while `before-quit` could open the ordinary exit confirmation. The old process
therefore retained the single-instance lock while NSIS attempted to relaunch
the app. The second instance exited and the surviving first instance remained
hidden. Backend processes were also spawned without `windowsHide`, so their
console windows remained visible and made the failure look like a backend-only
startup.

The cold-start window was created with `show: false` and the main interface was
loaded from an async `setTimeout` whose rejection was outside the surrounding
`try/catch`. A renderer or bin-sync failure could consequently leave a healthy
Electron process with no visible main window.

### Suggested Action

Maintain explicit install/exit lifecycle flags. Before calling
`quitAndInstall(false, true)`, stop child processes and let both `close` and
`before-quit` proceed. On relaunch, show and focus the existing window. Spawn
Windows child processes with `windowsHide: true`, load a packaged skeleton
immediately, await the main-interface load directly, and make failure paths
show the window and log the error.

### Metadata

- Source: error
- Related Files: src/main/index.js, tests/smoke/windowsUpdateLifecycle.test.mjs
- Tags: electron, electron-updater, nsis, windows, lifecycle, tray
- Pattern-Key: updater.windows_quit_install_lifecycle
- Recurrence-Count: 1
- First-Seen: 2026-07-24
- Last-Seen: 2026-07-24

### Resolution

- **Resolved**: 2026-07-24T07:35:00Z
- **Commit/PR**: v2.0.0 in-place release repair
- **Notes**: Added lifecycle bypasses, forced updater relaunch, hidden child consoles, visible skeleton/error fallbacks, and two regression tests.

---

## [LRN-20260810-004] best_practice

**Logged**: 2026-08-10T02:54:44Z
**Priority**: high
**Status**: resolved
**Area**: development

### Summary

`electron-vite dev --rendererOnly` is not an isolated renderer preview for this project.

### Details

Running the command still launched the existing Electron main bundle. The app then
started its local `app`, `fm_http`, and FAISS processes; FAISS startup replaced an
already-listening process on port 5533. A renderer-only visual check can therefore
change local service state even though the command name suggests that only Vite will
run.

### Suggested Action

For component visual QA, use a temporary plain Vite entry that mounts only the target
Vue component with the required router, i18n, Vuetify, token, and icon providers. Bind
it to an explicit loopback port, capture light/dark/responsive screenshots, stop the
server, remove the temporary harness, and audit listener ports afterward. Reserve
`electron-vite dev` for end-to-end application checks where service startup is intended.

### Metadata

- Source: error
- Related Files: electron.vite.config.mjs, src/renderer/src/main.js
- Tags: electron-vite, visual-qa, local-services, renderer, isolation
- Pattern-Key: development.renderer_visual_qa_isolation
- Recurrence-Count: 1
- First-Seen: 2026-08-10
- Last-Seen: 2026-08-10

### Resolution

- **Resolved**: 2026-08-10T02:54:44Z
- **Commit/PR**: working tree
- **Notes**: Re-ran the review UI in an isolated Vite harness, captured desktop light/dark and 720px screenshots, removed the harness, and verified its temporary listener ports were closed.

---
