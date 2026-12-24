/**
 * Moving focus after the person's own action removed or replaced what they
 * were on. It is only moved if focus is still where the action left it (in
 * `from`, or nowhere), never on a refetch.
 */
export function useRefocus(rootRef) {
  const elementOf = key => rootRef.current?.querySelector(`[data-key="${key}"]`)

  const refocus = (selectors, from) => {
    if (document.activeElement !== document.body && !from?.contains(document.activeElement)) return
    // After the render that removes or replaces what had it.
    setTimeout(() => {
      const target = selectors.map(s => rootRef.current?.querySelector(s)).find(Boolean)
      target?.focus({ preventScroll: true })
    })
  }

  return { refocus, elementOf }
}
