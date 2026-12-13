import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { inspectRepositoryIndex } from '../../../src/main/agentWorkflows/RepositoryIndexInspector.js'

function withRepository(run) {
  const repository = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-agent-index-'))
  fs.mkdirSync(path.join(repository, '.gitgo'))
  try {
    return run(repository, path.join(repository, '.gitgo'))
  } finally {
    fs.rmSync(repository, { force: true, recursive: true })
  }
}

test('classifies missing, partial, ready, and active index states', () => {
  withRepository((repository, indexRoot) => {
    assert.equal(inspectRepositoryIndex(repository).status, 'missing')
    fs.writeFileSync(path.join(indexRoot, 'code_index.db'), 'db')
    assert.equal(inspectRepositoryIndex(repository).status, 'partial')
    fs.writeFileSync(path.join(indexRoot, 'code_index.faiss'), 'vectors')
    assert.deepEqual(inspectRepositoryIndex(repository), {
      status: 'ready',
      hasDatabase: true,
      hasVectors: true,
      indexing: false,
      moduleAnalyzing: false
    })
    fs.writeFileSync(path.join(indexRoot, 'indexing.temp'), 'active')
    assert.equal(inspectRepositoryIndex(repository).status, 'indexing')
  })
})

test('does not accept symlinks as verified index evidence', (context) => {
  if (process.platform === 'win32') {
    context.skip('Creating a symlink requires environment-dependent Windows privileges')
    return
  }
  withRepository((repository, indexRoot) => {
    const source = path.join(repository, 'source.db')
    fs.writeFileSync(source, 'not authority')
    fs.symlinkSync(source, path.join(indexRoot, 'code_index.db'))
    assert.equal(inspectRepositoryIndex(repository).status, 'missing')
  })
})

test('rejects roots and relative paths', () => {
  assert.throws(() => inspectRepositoryIndex('.'), /non-root absolute/u)
  assert.throws(() => inspectRepositoryIndex(path.parse(process.cwd()).root), /non-root absolute/u)
})
