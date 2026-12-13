const lifecycleQueues = new Map()

export function enqueuePaperclipLifecycle(instanceKey, operation) {
  if (typeof instanceKey !== 'string' || instanceKey.length === 0 || typeof operation !== 'function') {
    return Promise.reject(new TypeError('Invalid Paperclip lifecycle operation'))
  }
  const previous = lifecycleQueues.get(instanceKey) ?? Promise.resolve()
  const pending = previous.catch(() => undefined).then(operation)
  const tail = pending.catch(() => undefined)
  lifecycleQueues.set(instanceKey, tail)
  void tail.finally(() => {
    if (lifecycleQueues.get(instanceKey) === tail) lifecycleQueues.delete(instanceKey)
  })
  return pending
}
