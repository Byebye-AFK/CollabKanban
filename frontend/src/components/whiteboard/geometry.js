/**
 * Canvas geometry, with no React in it. A rectangle is `{x, y, width, height}`
 * in canvas units; a view is `{x, y, zoom}`, where
 * screen = canvas * zoom + (x, y), measured from the stage's top left.
 */

export const TILE = Object.freeze({ width: 240, height: 96 })
export const ZOOM_MIN = 0.2
export const ZOOM_MAX = 2
export const COORD_MAX = 100000
export const SIZE_MIN = 40
export const SIZE_MAX = 4000

const GAP = 24
const ORIGIN_MARGIN = 40

const clamp = (n, low, high) => Math.min(high, Math.max(low, n))

export const clampCoord = n => clamp(Math.round(Number(n) || 0), -COORD_MAX, COORD_MAX)
export const clampSize = n => clamp(Math.round(Number(n) || 0), SIZE_MIN, SIZE_MAX)
export const clampZoom = zoom => clamp(zoom, ZOOM_MIN, ZOOM_MAX)

export const clampRect = ({ x, y, width, height }) => ({
  x: clampCoord(x), y: clampCoord(y), width: clampSize(width), height: clampSize(height),
})

export const toCanvas = (view, p) => ({ x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom })
export const toScreen = (view, p) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y })

export const centreOf = r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

/** `view` zoomed by `factor`, with the canvas point under screen point `at` staying put. */
export function zoomAbout(view, at, factor) {
  const zoom = clampZoom(view.zoom * factor) || view.zoom
  const ratio = zoom / view.zoom
  return { zoom, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio }
}

export function boundsOf(rects) {
  if (rects.length === 0) return null
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const r of rects) {
    left = Math.min(left, r.x)
    top = Math.min(top, r.y)
    right = Math.max(right, r.x + r.width)
    bottom = Math.max(bottom, r.y + r.height)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The view showing everything in a stage of `size`; content is never enlarged. */
export function fitView(rects, size, padding = 40) {
  const bounds = boundsOf(rects)
  if (!bounds) return { zoom: 1, x: ORIGIN_MARGIN, y: ORIGIN_MARGIN }
  const zoom = clampZoom(Math.min(
    1,
    (size.width - padding * 2) / bounds.width,
    (size.height - padding * 2) / bounds.height,
  ))
  const centre = centreOf(bounds)
  return { zoom, x: size.width / 2 - centre.x * zoom, y: size.height / 2 - centre.y * zoom }
}

export const contains = (r, p) =>
  p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height

/** The last (topmost) of `rects` holding the point, or null. */
export function hitTest(rects, point) {
  for (let i = rects.length - 1; i >= 0; i -= 1) {
    if (contains(rects[i], point)) return rects[i]
  }
  return null
}

export const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

export const isInside = (inner, outer) =>
  contains(outer, inner) && contains(outer, { x: inner.x + inner.width, y: inner.y + inner.height })

export const rectFromPoints = (a, b) => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
})

/** Whether a marquee takes an object. A box is a container, so it must be wholly inside. */
export const inMarquee = (object, area) =>
  (object.kind === 'BOX' ? isInside(object, area) : overlaps(object, area))

/** Where the line from the rectangle's centre towards `toward` crosses its edge. */
export function clipToRect(r, toward) {
  const c = centreOf(r)
  const dx = toward.x - c.x
  const dy = toward.y - c.y
  if (dx === 0 && dy === 0) return c
  const scale = Math.min(
    dx === 0 ? Infinity : r.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : r.height / 2 / Math.abs(dy),
  )
  return { x: c.x + dx * scale, y: c.y + dy * scale }
}

/** An arrow's line between two rectangles, or null when they share a centre. */
export function arrowEnds(from, to) {
  const a = centreOf(from)
  const b = centreOf(to)
  if (a.x === b.x && a.y === b.y) return null
  const start = clipToRect(from, b)
  const end = clipToRect(to, a)
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y }
}

/** The free place for something of `size` closest to `centre`, searched ring by ring. */
export function nextFreeSpot(occupied, centre, size) {
  const home = { x: centre.x - size.width / 2, y: centre.y - size.height / 2 }
  const stepX = Math.min(size.width, TILE.width) / 2 + GAP
  const stepY = Math.min(size.height, TILE.height) / 2 + GAP
  const isFree = spot => !occupied.some(r => overlaps(
    { x: spot.x - GAP / 2, y: spot.y - GAP / 2, width: size.width + GAP, height: size.height + GAP }, r,
  ))
  for (let ring = 0; ring <= 60; ring += 1) {
    const candidates = []
    for (let i = -ring; i <= ring; i += 1) {
      for (let j = -ring; j <= ring; j += 1) {
        if (Math.max(Math.abs(i), Math.abs(j)) === ring) candidates.push([i * stepX, j * stepY])
      }
    }
    candidates.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    for (const [dx, dy] of candidates) {
      const spot = { x: clampCoord(home.x + dx), y: clampCoord(home.y + dy) }
      if (isFree(spot)) return spot
    }
  }
  return { x: clampCoord(home.x), y: clampCoord(home.y) }
}

/** `count` places for things of one size, in a tidy block near `centre`. */
export function gridSpots(count, occupied, centre, size, maxColumns = Infinity) {
  if (count <= 0) return []
  const columns = Math.max(1, Math.min(count, Math.ceil(Math.sqrt(count)), maxColumns))
  const rows = Math.ceil(count / columns)
  const block = {
    width: columns * size.width + (columns - 1) * GAP,
    height: rows * size.height + (rows - 1) * GAP,
  }
  const at = nextFreeSpot(occupied, centre, block)
  return Array.from({ length: count }, (_, i) => ({
    x: clampCoord(at.x + (i % columns) * (size.width + GAP)),
    y: clampCoord(at.y + Math.floor(i / columns) * (size.height + GAP)),
  }))
}

/** `rect` with one corner (nw, ne, sw, se) dragged by (dx, dy), within the size limits. */
export function resizeRect(rect, corner, dx, dy) {
  const west = corner.includes('w')
  const north = corner.startsWith('n')
  const width = clampSize(rect.width + (west ? -dx : dx))
  const height = clampSize(rect.height + (north ? -dy : dy))
  return clampRect({
    x: west ? rect.x + rect.width - width : rect.x,
    y: north ? rect.y + rect.height - height : rect.y,
    width,
    height,
  })
}
