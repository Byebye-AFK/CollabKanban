import { useEffect, useRef } from 'react'

const TYPING = 'input, textarea, select'

/**
 * The canvas's keyboard. It listens on the window, so keys work even when
 * focus has fallen to the body, and stands aside while `isBlocked` (a dialog
 * is open above). Each of `keys` returns true when it used the key.
 */
export function useCanvasKeys(rootRef, stageRef, isBlocked, keys) {
  const latest = useRef(keys)
  latest.current = keys
  const spaceRef = useRef(false)

  useEffect(() => {
    if (isBlocked) return undefined
    const isOurs = target => target === document.body || rootRef.current?.contains(target)

    const onKeyDown = (e) => {
      if (e.defaultPrevented || !isOurs(e.target)) return
      const typing = e.target.matches?.(TYPING)
      const mod = e.ctrlKey || e.metaKey
      const k = latest.current
      const key = e.key.toLowerCase()
      let used = false
      if (key === 'escape') used = k.escape()
      else if (typing) return
      else if (mod && key === 'z') used = e.shiftKey ? k.redo() : k.undo()
      else if (mod && key === 'y') used = k.redo()
      else if (mod && key === 'a') used = k.selectAll()
      else if (mod || e.altKey && !key.startsWith('arrow')) return
      else if (key === 'delete' || key === 'backspace') used = k.remove(e.target)
      else if (key.startsWith('arrow')) used = k.arrow(e)
      else if (key === 'enter') used = k.enter(e.target)
      else if (key === ' ') {
        if (e.target.closest?.('button')) return
        if (!k.space(e.target, e)) spaceRef.current = true
        used = true
      }
      if (used) e.preventDefault()
    }
    const onKeyUp = (e) => { if (e.key === ' ') spaceRef.current = false }
    // The page's search hotkey would take focus behind the canvas.
    const holdSearch = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const release = () => { spaceRef.current = false }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keydown', holdSearch, true)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', release)
    return () => {
      release()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keydown', holdSearch, true)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', release)
    }
  }, [rootRef, stageRef, isBlocked])

  return spaceRef
}
