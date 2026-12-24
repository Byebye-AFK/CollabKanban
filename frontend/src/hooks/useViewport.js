import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fitView, toCanvas, zoomAbout } from '../components/whiteboard/geometry'

const ZOOM_STEP = 1.2
/** Below this, text is too small to type in. */
const READABLE = 0.6

/**
 * Where the canvas is looked at from. `rects` are what Fit shows, and what
 * the canvas opens fitted to. The wheel over `rootRef` never zooms the page:
 * with Ctrl or ⌘ it zooms the canvas, and over the stage it pans.
 */
export function useViewport(rootRef, stageRef, rects) {
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 })
  const latest = useRef(rects)
  latest.current = rects

  const stageBox = useCallback(() => {
    const box = stageRef.current?.getBoundingClientRect()
    return {
      left: box?.left ?? 0,
      top: box?.top ?? 0,
      width: box?.width || window.innerWidth,
      height: box?.height || window.innerHeight,
    }
  }, [stageRef])

  /** A pointer's place measured from the stage's top left. */
  const local = useCallback(e => {
    const box = stageBox()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }, [stageBox])

  const fit = useCallback(() => setView(fitView(latest.current, stageBox())), [stageBox])
  useLayoutEffect(fit, [fit])

  const centre = () => {
    const { width, height } = stageBox()
    return toCanvas(view, { x: width / 2, y: height / 2 })
  }

  const zoomBy = direction => setView(now => {
    const { width, height } = stageBox()
    return zoomAbout(now, { x: width / 2, y: height / 2 }, direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)
  })

  const panBy = useCallback((dx, dy) => setView(now => ({ ...now, x: now.x + dx, y: now.y + dy })), [])

  /** Pans just far enough to bring `rect` wholly into view, or to its top left. */
  const reveal = rect => setView(now => {
    const { width, height } = stageBox()
    const shift = (start, length, room) => {
      if (start < 0 || length > room) return 16 - start
      return start + length > room ? room - 16 - start - length : 0
    }
    const dx = shift(rect.x * now.zoom + now.x, rect.width * now.zoom, width)
    const dy = shift(rect.y * now.zoom + now.y, rect.height * now.zoom, height)
    return dx || dy ? { ...now, x: now.x + dx, y: now.y + dy } : now
  })

  /** Brings `rect` to full size, high enough to stay above a phone's keyboard. */
  const readAt = rect => setView(now => {
    if (now.zoom >= READABLE) return now
    const { width, height } = stageBox()
    return { zoom: 1, x: width / 2 - rect.x - rect.width / 2, y: height * 0.35 - rect.y - rect.height / 2 }
  })

  useEffect(() => {
    const root = rootRef.current
    const onWheel = e => {
      const isZoom = e.ctrlKey || e.metaKey
      // Long text in a selected note scrolls instead.
      const reading = e.target.closest?.('.is-selected .wb-shape-text')
      const scrolls = e.target.closest?.('textarea') || (reading && reading.scrollHeight > reading.clientHeight)
      const onStage = stageRef.current?.contains(e.target) && !scrolls
      if (!isZoom && !onStage) return
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : 1
      if (!isZoom) {
        const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
        panBy(-dx * unit, -dy * unit)
        return
      }
      // One notch of a mouse wheel is far more than a trackpad pinch sends.
      const delta = Math.max(-25, Math.min(25, e.deltaY * unit))
      const at = local(e)
      setView(now => zoomAbout(now, at, Math.exp(-delta * 0.01)))
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [rootRef, stageRef, local, panBy])

  return { view, setView, fit, zoomBy, panBy, reveal, readAt, centre, local }
}
