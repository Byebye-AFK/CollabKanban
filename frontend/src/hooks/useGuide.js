import { useCallback, useEffect, useState } from 'react'
import { hasSeenGuide, setGuideSeen } from '../api/guideApi'

/**
 * Opens one part of the first-time guide by itself, once per user, as soon
 * as `isReady` (what it points at is on screen).
 *
 * @param {'home'|'board'} part
 * @returns {{isOpen: boolean, open: Function, close: Function}}
 */
export function useGuide(part, user, isReady) {
  const [isOpen, setOpen] = useState(false)

  useEffect(() => {
    if (isReady && !hasSeenGuide(user, part)) setOpen(true)
  }, [isReady, user, part])

  const open = useCallback(() => setOpen(true), [])
  const close = useCallback(() => {
    setGuideSeen(user, part)
    setOpen(false)
  }, [user, part])

  return { isOpen, open, close }
}
