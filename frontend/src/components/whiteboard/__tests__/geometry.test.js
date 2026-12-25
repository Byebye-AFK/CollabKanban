import { describe, expect, test } from 'vitest'
import {
  arrowEnds, boundsOf, clampCoord, clampRect, clipToRect, fitView, gridSpots, hitTest, inMarquee,
  isInside, nextFreeSpot, overlaps, rectFromPoints, resizeRect, toCanvas, toScreen, zoomAbout,
} from '../geometry'

const rect = (x, y, width = 100, height = 50) => ({ x, y, width, height })

describe('screen and canvas', () => {
  const view = { x: 40, y: -20, zoom: 2 }

  test('convert both ways', () => {
    expect(toCanvas(view, { x: 240, y: 80 })).toEqual({ x: 100, y: 50 })
    expect(toScreen(view, { x: 100, y: 50 })).toEqual({ x: 240, y: 80 })
  })

  test('zooming keeps the point under the pointer still', () => {
    const at = { x: 300, y: 200 }
    const next = zoomAbout({ x: 40, y: -20, zoom: 1 }, at, 1.5)
    expect(next.zoom).toBe(1.5)
    expect(toScreen(next, toCanvas({ x: 40, y: -20, zoom: 1 }, at))).toEqual(at)
  })

  test('zoom stays between 0.2 and 2', () => {
    expect(zoomAbout(view, { x: 0, y: 0 }, 10).zoom).toBe(2)
    expect(zoomAbout(view, { x: 0, y: 0 }, 0.001).zoom).toBe(0.2)
    expect(zoomAbout({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, NaN).zoom).toBe(1)
  })
})

describe('bounds and fit', () => {
  test('bounds of several rectangles, or null', () => {
    expect(boundsOf([])).toBeNull()
    expect(boundsOf([rect(-10, 5), rect(200, 100)])).toEqual({ x: -10, y: 5, width: 310, height: 145 })
  })

  test('fit shows everything, centred, never enlarged past 1', () => {
    const size = { width: 800, height: 600 }
    const small = fitView([rect(0, 0)], size)
    expect(small).toEqual({ zoom: 1, x: 350, y: 275 })
    const wide = fitView([rect(0, 0), rect(1900, 0)], size, 0)
    expect(wide.zoom).toBe(0.4)
    expect(toScreen(wide, { x: 1000, y: 25 })).toEqual({ x: 400, y: 300 })
  })

  test('fit stops at the smallest zoom, and an empty canvas starts near the origin', () => {
    expect(fitView([rect(0, 0), rect(90000, 0)], { width: 800, height: 600 }).zoom).toBe(0.2)
    expect(fitView([], { width: 800, height: 600 })).toEqual({ zoom: 1, x: 40, y: 40 })
  })

  test('ten thousand rectangles are fine', () => {
    const many = Array.from({ length: 20000 }, (_, i) => rect(i, i))
    expect(boundsOf(many).width).toBe(20099)
  })
})

describe('hit and marquee', () => {
  test('the topmost (last) rectangle under a point wins', () => {
    const list = [{ key: 'a', ...rect(0, 0) }, { key: 'b', ...rect(50, 0) }]
    expect(hitTest(list, { x: 60, y: 10 }).key).toBe('b')
    expect(hitTest(list, { x: 10, y: 10 }).key).toBe('a')
    expect(hitTest(list, { x: 500, y: 10 })).toBeNull()
  })

  test('a marquee drawn in any direction', () => {
    expect(rectFromPoints({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, width: 40, height: 60 })
    expect(overlaps(rect(0, 0), rect(90, 40))).toBe(true)
    expect(overlaps(rect(0, 0), rect(100, 0))).toBe(false)
    expect(isInside(rect(10, 10, 5, 5), rect(0, 0))).toBe(true)
  })

  test('takes what it touches, but a box only when it is wholly inside', () => {
    const area = rect(20, 20, 20, 20)
    expect(inMarquee({ key: 'item:1', ...rect(0, 0) }, area)).toBe(true)
    expect(inMarquee({ key: 'shape:1', kind: 'BOX', ...rect(0, 0) }, area)).toBe(false)
    expect(inMarquee({ key: 'shape:1', kind: 'BOX', ...rect(25, 25, 5, 5) }, area)).toBe(true)
  })
})

describe('arrows', () => {
  test('a line leaves a rectangle at its edge', () => {
    const box = rect(0, 0, 100, 50)
    expect(clipToRect(box, { x: 500, y: 25 })).toEqual({ x: 100, y: 25 })
    expect(clipToRect(box, { x: 50, y: -100 })).toEqual({ x: 50, y: 0 })
    expect(clipToRect(box, { x: 50, y: 25 })).toEqual({ x: 50, y: 25 })
  })

  test('both ends are clipped, and there is none for centres on top of each other', () => {
    expect(arrowEnds(rect(0, 0), rect(300, 0))).toEqual({ x1: 100, y1: 25, x2: 300, y2: 25 })
    expect(arrowEnds(rect(0, 0), rect(0, 0))).toBeNull()
  })
})

describe('free spots', () => {
  const size = { width: 240, height: 96 }

  test('the view centre when it is free', () => {
    expect(nextFreeSpot([], { x: 0, y: 0 }, size)).toEqual({ x: -120, y: -48 })
  })

  test('the nearest free place otherwise', () => {
    const taken = [rect(-120, -48, 240, 96)]
    const spot = nextFreeSpot(taken, { x: 0, y: 0 }, size)
    expect(overlaps({ ...spot, ...size }, taken[0])).toBe(false)
    expect(Math.hypot(spot.x + 120, spot.y + 48)).toBeLessThan(300)
  })

  test('a grid for several, none on top of another or of what is there', () => {
    const taken = [rect(-120, -48, 240, 96)]
    const spots = gridSpots(7, taken, { x: 0, y: 0 }, size)
    expect(spots).toHaveLength(7)
    const all = [...taken, ...spots.map(s => ({ ...s, ...size }))]
    all.forEach((a, i) => all.slice(i + 1).forEach(b => expect(overlaps(a, b)).toBe(false)))
    expect(new Set(spots.map(s => s.x)).size).toBe(3)
    expect(gridSpots(0, [], { x: 0, y: 0 }, size)).toEqual([])
  })
})

describe('the server ranges', () => {
  test('coordinates are whole and within +-100000', () => {
    expect(clampCoord(1.6)).toBe(2)
    expect(clampCoord(-2e6)).toBe(-100000)
    expect(clampCoord(2e6)).toBe(100000)
    expect(clampCoord(undefined)).toBe(0)
  })

  test('sizes are within 40..4000', () => {
    expect(clampRect({ x: 0.4, y: 0, width: 3, height: 9999 })).toEqual({ x: 0, y: 0, width: 40, height: 4000 })
  })

  test('resizing from a corner keeps the opposite one still', () => {
    const start = rect(100, 100, 200, 100)
    expect(resizeRect(start, 'se', 50, 20)).toEqual({ x: 100, y: 100, width: 250, height: 120 })
    expect(resizeRect(start, 'nw', 50, 20)).toEqual({ x: 150, y: 120, width: 150, height: 80 })
    expect(resizeRect(start, 'ne', -500, 0)).toEqual({ x: 100, y: 100, width: 40, height: 100 })
    expect(resizeRect(start, 'sw', 500, -500)).toEqual({ x: 260, y: 100, width: 40, height: 40 })
  })
})
