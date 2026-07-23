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
