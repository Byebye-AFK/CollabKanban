import { useEffect, useRef, useState } from 'react'

/** Width of the strip at the left screen edge that opens the drawer. */
export const EDGE_PX = 16
/** How long the pointer must rest in the strip before the drawer opens. */
export const OPEN_DELAY_MS = 150
/** How long the pointer must stay out of the sidebar before it closes. */
export const CLOSE_DELAY_MS = 300

const MOUSE_QUERY = '(hover: hover) and (pointer: fine)'
// Menus, popovers and dialogs opened from the sidebar live outside it in
// the DOM (portals); they count as part of it.
const POPOVER_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"], [data-sidebar-popover]'

/** True on devices whose primary input is a real mouse. */
export function useHasMouse() {
  const read = () => typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(MOUSE_QUERY).matches
  const [hasMouse, setHasMouse] = useState(read)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia(MOUSE_QUERY)
    const onChange = () => setHasMouse(query.matches)
    onChange()
    query.addEventListener?.('change', onChange)
    return () => query.removeEventListener?.('change', onChange)
  }, [])

  return hasMouse
}

/**
 * Opens the drawer when a mouse pointer rests at the left screen edge,
 * and closes it when the pointer has left the sidebar for a moment.
 *
 * "Inside" is the sidebar, the logo button (both in `insideRefs`) and any
 * menu or dialog opened from them. Closing only arms once the pointer has
 * been inside, so a drawer opened by keyboard is not closed by a mouse
 * that was never near it. Does nothing without a real mouse.
 *
 * @param {{ isOpen: boolean, onOpen: (info: {source: 'hover'}) => void,
 *           onClose: () => void, insideRefs: Array<{current: Element|null}>,
 *           noOpenRefs?: Array<{current: Element|null}> }} options
 * `noOpenRefs` are elements (the logo) over which resting never opens.
 */
export function useEdgeHover({ isOpen, onOpen, onClose, insideRefs, noOpenRefs = [] }) {
  const hasMouse = useHasMouse()
  const latest = useRef({})
  latest.current = { ...latest.current, isOpen, onOpen, onClose, insideRefs, noOpenRefs }

  useEffect(() => {
    if (!hasMouse) return undefined
    let openTimer = null
    let closeTimer = null
    let hasEntered = false
    let wasOpen = latest.current.isOpen

    const clearOpen = () => { clearTimeout(openTimer); openTimer = null }
    const clearClose = () => { clearTimeout(closeTimer); closeTimer = null }

    // The drawer opening or closing (by any means) starts a clean slate:
    // the pointer has not "entered" the new state's sidebar yet.
    const sync = () => {
      const open = latest.current.isOpen
      if (open !== wasOpen) {
        wasOpen = open
        hasEntered = false
        clearOpen()
        clearClose()
      }
      return open
    }
    // Also run when the state changes with no pointer event in between
    // (closed -> open -> closed between two events would go unnoticed).
    latest.current.reset = () => {
      // Our own hover-open already updated wasOpen; keep its hasEntered.
      if (latest.current.isOpen === wasOpen) return
      wasOpen = latest.current.isOpen
      hasEntered = false
      clearOpen()
      clearClose()
    }

    const isInside = (node) => {
      if (!(node instanceof Element)) return false
      if (latest.current.insideRefs.some(ref => ref.current?.contains(node))) return true
      return node.closest(POPOVER_SELECTOR) !== null
    }
    const isOverNoOpen = (node) =>
      node instanceof Element && latest.current.noOpenRefs.some(ref => ref.current?.contains(node))

    const armClose = () => {
      if (!sync() || !hasEntered || closeTimer) return
      closeTimer = setTimeout(() => {
        closeTimer = null
        // A dialog opened from the sidebar is still in use.
        if (document.querySelector('[role="dialog"]')) return
        if (latest.current.isOpen) {
          hasEntered = false
          wasOpen = false
          latest.current.onClose()
        }
      }, CLOSE_DELAY_MS)
    }

    const onMove = (e) => {
      if (e.pointerType !== 'mouse') return
      if (sync()) {
        if (isInside(e.target)) {
          hasEntered = true
          clearClose()
        } else {
          armClose()
        }
        return
      }
      if (e.clientX <= EDGE_PX && !isOverNoOpen(e.target)) {
        if (!openTimer && !document.querySelector('[role="dialog"]')) {
          openTimer = setTimeout(() => {
            openTimer = null
            if (sync()) return
            hasEntered = true
            wasOpen = true
            latest.current.onOpen({ source: 'hover' })
          }, OPEN_DELAY_MS)
        }
      } else {
        clearOpen()
      }
    }

    // Out of the window: pointerout with no target to enter, or the
    // document's own pointerleave.
    const onOut = (e) => {
      if (e.pointerType !== 'mouse' || e.relatedTarget !== null) return
      clearOpen()
      armClose()
    }
    const onDocLeave = (e) => {
      if (e.pointerType !== 'mouse') return
      clearOpen()
      armClose()
    }
    const onBlur = () => clearOpen()

    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('pointerleave', onDocLeave)
    window.addEventListener('blur', onBlur)
    return () => {
      latest.current.reset = undefined
      clearOpen()
      clearClose()
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('pointerleave', onDocLeave)
      window.removeEventListener('blur', onBlur)
    }
  }, [hasMouse])

  useEffect(() => { latest.current.reset?.() }, [isOpen, hasMouse])
}
