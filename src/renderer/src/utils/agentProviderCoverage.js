function hasUniqueResourceIds(resource, result) {
  if (!Array.isArray(result)) return false
  const seen = new Set()
  for (const item of result) {
    const id = resource === 'snapshots' ? item : item?.id
    if (typeof id !== 'string' || !id.trim() || seen.has(id)) return false
    seen.add(id)
  }
  return true
}

export function createProviderReader(read) {
  let current = 0
  return async function load({ resource, app, available }) {
    const sequence = ++current
    const scope = { resource, app }
    if (!available) return { ...scope, error: 'CC_SWITCH_CORE_UNAVAILABLE' }
    try {
      const response = await read({ resource, app: resource === 'providers' ? app : null })
      if (sequence !== current) return null
      if (response?.resource !== resource || !hasUniqueResourceIds(resource, response?.result)) {
        return { ...scope, error: 'CC_SWITCH_MANAGER_PROTOCOL_INVALID' }
      }
      return { ...scope, [resource]: response.result, error: null }
    } catch (error) {
      if (sequence !== current) return null
      return { ...scope, error: error?.code || 'CC_SWITCH_CORE_READ_FAILED' }
    }
  }
}

export function localModelNames(models) {
  if (!Array.isArray(models)) return null
  const names = models
    .map((model) => model?.name)
    .filter((name) => typeof name === 'string' && name.trim() && name.length <= 256)
  if (names.length !== models.length) return null
  return [...new Set(names)].sort()
}
