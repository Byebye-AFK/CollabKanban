import { useEffect } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * What a full-screen dialog owes the page behind it: it does not scroll,
 * focus moves in (to `initialRef`) and goes back to the opener afterwards.
 * Returns a keydown handler that keeps Tab inside `rootRef`.
 */
export function useDialogFocus(rootRef, initialRef) {
  useEffect(() => {
    const opener = document.activeElement
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    initialRef.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = before
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [initialRef])

  return (e) => {
    if (e.key !== 'Tab') return
    const all = [...rootRef.current.querySelectorAll(FOCUSABLE)]
    const edge = e.shiftKey ? all[0] : all.at(-1)
    if (document.activeElement !== edge) return
    e.preventDefault()
    ;(e.shiftKey ? all.at(-1) : all[0])?.focus()
  }
}
