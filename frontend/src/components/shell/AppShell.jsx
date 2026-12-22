import React, { useCallback, useEffect, useRef, useState } from 'react'
import Sidebar from './Sidebar'
import SidebarLogo from './SidebarLogo'
import { useSwipe } from '../../hooks/useSwipe'
import { useEdgeHover } from '../../hooks/useEdgeHover'
import '../../styles/shell.css'

const SIDEBAR_ID = 'app-sidebar'
const STORAGE_KEY = 'ck.sidebarOpen'

// Storage can be missing or throw (private mode, blocked site data); the
// drawer then simply starts closed and forgets.
function readOpen() {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeOpen(isOpen) {
  try {
    sessionStorage.setItem(STORAGE_KEY, String(isOpen))
  } catch {
    // Nothing to do: the drawer still works, it just is not remembered.
  }
}

/**
 * The signed-in frame: the page fills the window, and the sidebar is a
 * drawer that slides over it.
 *
 * The drawer starts closed and is opened by the CollabKanban logo at the
 * top left (which stays put and closes it again), by resting a mouse at
 * the left screen edge, or, on touch screens, by a swipe in from the left
 * edge. Moving the mouse out of the sidebar, a swipe left, the backdrop,
 * Escape, or picking somewhere to go puts it away. Whether it is open is
 * remembered for the browser session, so moving between pages does not
 * reset it.
 */
export default function AppShell({ children, onNavigate, onOpenBoard, ...sidebar }) {
  const [isOpen, setOpen] = useState(readOpen)
  const toggleRef = useRef(null)
  const drawerRef = useRef(null)
  const hasMounted = useRef(false)
  // Opening by hover must never pull focus out of a field being typed in.
  const skipFocus = useRef(false)

  const open = useCallback(() => setOpen(true), [])
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen
  const openByHover = useCallback(() => {
    // Already open: no state change means no effect run to clear the flag.
    if (isOpenRef.current) return
    skipFocus.current = true
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => writeOpen(isOpen), [isOpen])

  // When it opens (not on first render), focus moves into the drawer.
  useEffect(() => {
    // The flag only ever applies to the change that set it.
    const skip = skipFocus.current
    skipFocus.current = false
    if (!hasMounted.current) {
      hasMounted.current = true
      return
    }
    if (!isOpen || skip) return
    const target = drawerRef.current?.querySelector('[aria-current="page"]')
      ?? drawerRef.current?.querySelector('button')
    target?.focus()
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return
      close()
      toggleRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isOpen, close])

  useSwipe({ isOpen, onOpen: open, onClose: close })
  useEdgeHover({ isOpen, onOpen: openByHover, onClose: close, insideRefs: [drawerRef, toggleRef], noOpenRefs: [toggleRef] })

  const navigate = (...args) => {
    close()
    onNavigate?.(...args)
  }
  const openBoard = (...args) => {
    close()
    onOpenBoard?.(...args)
  }

  return (
    <div className="app">
      <Sidebar
        {...sidebar}
        id={SIDEBAR_ID}
        ref={drawerRef}
        collapsed={!isOpen}
        onNavigate={navigate}
        onOpenBoard={openBoard}
      />
      {isOpen && <div className="app-scrim" data-testid="app-scrim" onClick={close} aria-hidden="true" />}
      <SidebarLogo ref={toggleRef} isOpen={isOpen} controls={SIDEBAR_ID} onToggle={() => setOpen(o => !o)} />
      <main className="app-main">{children}</main>
    </div>
  )
}
