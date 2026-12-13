export function createMotionController(options) {
  const documentRef = options.documentRef ?? globalThis.document
  const motionQuery =
    options.motionQuery ?? globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
  let owner = null
  let disposed = false
  let starting = null

  const shouldReduce = () => Boolean(motionQuery?.matches)
  const shouldPause = () => Boolean(documentRef?.hidden)

  const finish = () => {
    owner?.complete?.()
    options.showStatic?.()
  }

  const sync = () => {
    if (disposed || !owner) return
    if (shouldReduce()) {
      finish()
    } else if (shouldPause()) {
      owner.pause?.()
    } else {
      owner.resume?.()
    }
  }

  const onVisibility = () => sync()
  const onMotionChange = () => sync()

  return Object.freeze({
    async start() {
      if (disposed) return null
      if (starting) return starting
      starting = Promise.resolve(options.create())
        .then((created) => {
          if (disposed) {
            created?.revert?.()
            return null
          }
          owner = created
          documentRef?.addEventListener?.('visibilitychange', onVisibility)
          motionQuery?.addEventListener?.('change', onMotionChange)
          sync()
          return owner
        })
        .finally(() => {
          starting = null
        })
      return starting
    },
    pause() {
      owner?.pause?.()
    },
    resume() {
      if (!shouldReduce() && !shouldPause()) owner?.resume?.()
    },
    finish,
    dispose() {
      if (disposed) return
      disposed = true
      documentRef?.removeEventListener?.('visibilitychange', onVisibility)
      motionQuery?.removeEventListener?.('change', onMotionChange)
      owner?.revert?.()
      owner = null
    }
  })
}
