import { useEffect, useRef } from 'react'
import { useDoubleTap } from './useDoubleTap'
import { useFrame } from './useFrame'
import { hitTest, inMarquee, rectFromPoints, resizeRect, toCanvas, zoomAbout } from '../components/whiteboard/geometry'
import { inDrawOrder } from '../components/whiteboard/objects'

/** How far a pointer travels before a press becomes a drag, in screen pixels. */
const SLOP = 3
const INTERACTIVE = 'button, input, textarea, select, a, [data-nodrag]'

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/**
 * Turns pointer events on the stage into panning, pinching, selecting and
 * dragging. Positions being dragged go to `setPreview`; `onMove` gets them
 * once, when the pointer lets go. With a shape tool a tap calls `onPlace`;
 * with the arrow tool a drag, or two clicks, call `onConnect`; two taps on
 * one thing call `onActivate`. With `several` on, or Shift held, taps add to
 * the selection and a drag across empty space takes an area.
 */
export function useCanvasGestures({
  viewport, objects, canEdit, selection, setSelection, setPreview, onMove, spaceRef,
  tool, onPlace, onConnect, arrowFrom, setArrowFrom, setArrowTo, setMarquee, several, onActivate,
}) {
  const placing = canEdit && ['note', 'text', 'box'].includes(tool)
  const gesture = useRef(null)
  const touches = useRef(new Map())
  const frame = useFrame()
  const tap = useDoubleTap(onActivate)

  const cancel = () => {
    const current = gesture.current
    gesture.current = null
    if (current) {
      frame.flush()
      setPreview(new Map())
      setArrowTo(null)
      setMarquee(null)
    }
    return current !== null
  }

  // A gesture the browser never finished must not be left holding positions.
  const cancelRef = useRef(cancel)
  cancelRef.current = cancel
  useEffect(() => {
    const onBlur = () => {
      touches.current.clear()
      cancelRef.current()
    }
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('blur', onBlur)
      gesture.current = null
    }
  }, [])

  const startPinch = () => {
    cancel()
    const [a, b] = touches.current.values()
    gesture.current = { type: 'pinch', gap: distance(a, b) || 1, at: middle(a, b), view: viewport.view }
  }

  const begin = (type, e, extra) => {
    cancel()
    gesture.current = {
      type, pointerId: e.pointerId, start: viewport.local(e), view: viewport.view, moved: false, ...extra,
    }
  }

  const startObject = (e, key) => {
    const object = objects.get(key)
    if (tool === 'arrow' && object) return begin('arrow', e, { key })
    // Notes and text may be put on top of a box.
    if (placing && object?.kind === 'BOX') return begin('place', e)
    const multi = e.shiftKey || several
    const wasSelected = selection.has(key)
    // A box holds other things, so Shift+drag across it selects an area.
    if (multi && object?.kind === 'BOX' && !(several && wasSelected)) return begin('marquee', e, { toggle: key })
    if (e.shiftKey) {
      const next = new Set(selection)
      if (wasSelected) next.delete(key)
      else next.add(key)
      setSelection(next)
      if (wasSelected) return undefined
    } else if (!wasSelected) {
      setSelection(new Set(several ? [...selection, key] : [key]))
    }
    // An arrow goes where its ends go; it is only selected.
    if (!object) return undefined
    const moving = wasSelected ? selection : new Set(multi ? [...selection, key] : [key])
    const starts = startsOf(moving)
    return begin('drag', e, { key, starts, wasSelected, multi })
  }

  const startsOf = keys => new Map([...keys].filter(k => objects.has(k)).map(k => [k, objects.get(k)]))

  const dragFromButton = (current) => {
    const isSelected = selection.has(current.key)
    if (!isSelected) setSelection(new Set(several ? [...selection, current.key] : [current.key]))
    const keys = isSelected ? selection : [...(several ? selection : []), current.key]
    Object.assign(current, { type: 'drag', starts: startsOf(keys), wasSelected: isSelected })
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'touch') {
      // A first finger means none are down, whatever was missed before.
      if (e.isPrimary) touches.current.clear()
      touches.current.set(e.pointerId, viewport.local(e))
      if (touches.current.size === 2) return startPinch()
    }
    if (e.button !== 0 && e.button !== 1) return undefined
    if (e.button === 1 || spaceRef.current) return begin('pan', e)
    const handle = e.target.closest('[data-handle]')?.getAttribute('data-handle')
    const key = e.target.closest('[data-key]')?.getAttribute('data-key')
    if (e.target.closest(INTERACTIVE)) {
      // A finger on a small tile often lands on one of its buttons. A tap
      // still presses it; moving drags the tile.
      const onTile = canEdit && tool === 'select' && key && e.target.closest('button')
      return onTile ? begin('press', e, { key }) : undefined
    }
    if (handle && canEdit) return begin('resize', e, { handle, key, rect: objects.get(key) })
    if (key && canEdit) return startObject(e, key)
    if (placing) return begin('place', e)
    // A viewer can pick a thing out to read it.
    if ((e.shiftKey || several) && canEdit) return begin('marquee', e)
    return begin('pan', e, { select: key })
  }

  const onPointerMove = (e) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, viewport.local(e))
    const current = gesture.current
    if (!current) return
    // The button was let go somewhere that did not tell us.
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      cancel()
      return
    }
    if (current.type === 'pinch') {
      if (touches.current.size < 2) return
      const [a, b] = touches.current.values()
      const at = middle(a, b)
      const zoomed = zoomAbout(current.view, current.at, distance(a, b) / current.gap)
      const next = { ...zoomed, x: zoomed.x + at.x - current.at.x, y: zoomed.y + at.y - current.at.y }
      frame.paint(() => viewport.setView(next))
      return
    }
    if (current.pointerId !== e.pointerId) return
    const now = viewport.local(e)
    const dx = now.x - current.start.x
    const dy = now.y - current.start.y
    if (!current.moved) {
      if (Math.hypot(dx, dy) <= SLOP) return
      current.moved = true
      // Captured only now, so a plain click still reaches what was clicked.
      e.currentTarget.setPointerCapture?.(e.pointerId)
      if (current.type === 'press') dragFromButton(current)
    }
    const by = { x: dx / current.view.zoom, y: dy / current.view.zoom }
    if (current.type === 'pan' || current.type === 'place') {
      const next = { ...current.view, x: current.view.x + dx, y: current.view.y + dy }
      frame.paint(() => viewport.setView(next))
    } else if (current.type === 'marquee') {
      const area = rectFromPoints(toCanvas(current.view, current.start), toCanvas(current.view, now))
      current.area = area
      frame.paint(() => setMarquee(area))
    } else if (current.type === 'arrow') {
      setArrowFrom(current.key)
      const to = toCanvas(current.view, now)
      frame.paint(() => setArrowTo(to))
    } else if (current.type === 'resize') {
      const { x, y, width, height } = current.rect
      const places = new Map([[current.key, resizeRect({ x, y, width, height }, current.handle, by.x, by.y)]])
      current.places = places
      frame.paint(() => setPreview(places))
    } else if (current.type === 'drag') {
      const places = new Map([...current.starts].map(
        ([key, o]) => [key, { x: Math.round(o.x + by.x), y: Math.round(o.y + by.y) }],
      ))
      current.places = places
      frame.paint(() => setPreview(places))
    }
  }

  const connect = (from, to) => {
    setArrowFrom(null)
    onConnect(from, to)
  }

  const toggle = (key) => {
    const next = new Set(selection)
    if (!next.delete(key)) next.add(key)
    setSelection(next)
  }

  const finish = (current, point, event) => {
    // A plain tap on a thing, which twice running opens it.
    if (current.type === 'press') return
    const tapped = current.key ?? current.select
    if (!current.moved && tapped && tool === 'select' && !several && !current.multi && current.type !== 'resize') {
      tap(tapped, current.start, event)
    }
    if (current.type === 'pan') {
      if (!current.moved) {
        setSelection(new Set(current.select ? [current.select] : []))
        setArrowFrom(null)
      }
      return
    }
    if (current.type === 'marquee') {
      if (!current.moved) {
        if (current.toggle) toggle(current.toggle)
        else if (several) setSelection(new Set())
        return
      }
      setMarquee(null)
      const inside = inDrawOrder(objects).filter(o => inMarquee(o, current.area)).map(o => o.key)
      setSelection(new Set([...selection, ...inside]))
      return
    }
    if (current.type === 'place') {
      if (!current.moved) onPlace(point)
      return
    }
    if (current.type === 'arrow') {
      setArrowTo(null)
      if (current.moved) {
        const target = hitTest(inDrawOrder(objects), point)
        if (target && target.key !== current.key) connect(current.key, target.key)
        else setArrowFrom(null)
      } else if (arrowFrom && arrowFrom !== current.key) connect(arrowFrom, current.key)
      else setArrowFrom(current.key)
      return
    }
    if (current.type === 'resize') {
      if (!current.moved) return
      setPreview(new Map())
      const { x, y, width, height } = current.rect
      onMove([{ key: current.key, before: { x, y, width, height }, after: current.places.get(current.key) }])
      return
    }
    if (current.type !== 'drag') return
    if (current.moved) {
      setPreview(new Map())
      onMove([...current.places].map(([key, after]) => {
        const o = current.starts.get(key)
        const size = { width: o.width, height: o.height }
        return { key, before: { x: o.x, y: o.y, ...size }, after: { ...after, ...size } }
      }))
    } else if (current.wasSelected) {
      if (several) toggle(current.key)
      else if (!current.multi) setSelection(new Set([current.key]))
    }
  }

  const onPointerUp = (e) => {
    touches.current.delete(e.pointerId)
    const current = gesture.current
    if (!current || (current.pointerId !== undefined && current.pointerId !== e.pointerId)) {
      if (current?.type === 'pinch') gesture.current = null
      return
    }
    gesture.current = null
    frame.flush()
    finish(current, toCanvas(current.view, viewport.local(e)), e)
  }

  const onPointerCancel = (e) => {
    touches.current.delete(e.pointerId)
    cancel()
  }

  // Capture moving off a child (a finger starts with one) is not losing it.
  const onLostPointerCapture = (e) => {
    if (e.target === e.currentTarget && gesture.current?.pointerId === e.pointerId) cancel()
  }

  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture },
    cancel,
    isActive: () => gesture.current !== null,
  }
}
