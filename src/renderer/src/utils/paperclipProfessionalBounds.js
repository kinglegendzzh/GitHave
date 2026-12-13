const EMPTY_BOUNDS = Object.freeze({ height: 0, width: 0, x: 0, y: 0 })

function finiteNumber(value) {
  return Number.isFinite(value) ? value : null
}

export function clipProfessionalViewBounds({ rect, viewport } = {}) {
  const rectLeft = finiteNumber(rect?.left)
  const rectTop = finiteNumber(rect?.top)
  const rectRight = finiteNumber(rect?.right)
  const rectBottom = finiteNumber(rect?.bottom)
  const viewportWidth = finiteNumber(viewport?.width)
  const viewportHeight = finiteNumber(viewport?.height)

  if (
    rectLeft === null ||
    rectTop === null ||
    rectRight === null ||
    rectBottom === null ||
    viewportWidth === null ||
    viewportHeight === null ||
    viewportWidth < 0 ||
    viewportHeight < 0
  ) {
    return EMPTY_BOUNDS
  }

  const visibleWidth = Math.max(0, Math.floor(viewportWidth))
  const visibleHeight = Math.max(0, Math.floor(viewportHeight))
  const x = Math.min(visibleWidth, Math.max(0, Math.ceil(rectLeft)))
  const y = Math.min(visibleHeight, Math.max(0, Math.ceil(rectTop)))
  const right = Math.min(visibleWidth, Math.max(0, Math.floor(rectRight)))
  const bottom = Math.min(visibleHeight, Math.max(0, Math.floor(rectBottom)))

  if (right <= x || bottom <= y) {
    return Object.freeze({
      height: 0,
      width: 0,
      x,
      y
    })
  }

  return Object.freeze({
    height: bottom - y,
    width: right - x,
    x,
    y
  })
}
