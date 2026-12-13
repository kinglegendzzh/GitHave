'use strict'

function createProjectMemoryApi(ipcRenderer) {
  return Object.freeze({
    preview: Object.freeze(async (input) => {
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Reflect.ownKeys(input).length !== 1 ||
        !Object.hasOwn(input, 'repoId') ||
        typeof input.repoId !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(input.repoId)
      ) {
        return { status: 'invalid' }
      }
      return ipcRenderer.invoke('githave-project-memory:preview', { repoId: input.repoId })
    })
  })
}

module.exports = Object.freeze({ createProjectMemoryApi })
