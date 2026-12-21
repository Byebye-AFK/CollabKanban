import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon } from '../shell/icons'

/** Open dialogs, oldest first. Only the last one answers Escape. */
const openStack = []

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * The one dialog every page uses.
 *
 * Portalled into <body> so no ancestor can become its containing block,
 * and closed by Escape, the × button or a press on the backdrop. When dialogs
stack, Escape closes only the topmost. While `busy` (a request is in
flight) every way of closing is ignored, so a dialog cannot vanish
under its own save. Focus moves into the dialog on open (unless a child
already took it) and returns to whatever opened it on close. Pass
 * `as="form"` with `onSubmit` when the dialog is a form, so Enter in a
 * field submits it natively.
 */
export default function Modal({
  title,
  label = title,
  kicker,
  onClose,
  footer,
  children,
  as: Tag = 'div',
  onSubmit,
  busy = false,
}) {
  const token = useRef({})
  const dialogRef = useRef(null)
  const close = () => { if (!busy) onClose?.() }

  useEffect(() => {
    const mine = token.current
    openStack.push(mine)
    return () => {
      const i = openStack.indexOf(mine)
      if (i >= 0) openStack.splice(i, 1)
    }
  }, [])

  useEffect(() => {
    const opener = document.activeElement
    const dialog = dialogRef.current
    if (dialog && !dialog.contains(document.activeElement)) {
      const first = dialog.querySelector(FOCUSABLE)
      ;(first ?? dialog).focus()
    }
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && openStack.at(-1) === token.current) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return createPortal(
    <div
      className="ui-overlay"
      role="presentation"
      onMouseDown={e => { if (e.target === e.currentTarget) close() }}
    >
      <Tag
        className="ui-modal"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onSubmit={onSubmit}
      >
        <header className="ui-modal-head">
          <div>
            {kicker && <div className="ui-modal-kicker">{kicker}</div>}
            <h2 className="ui-modal-title">{title}</h2>
          </div>
          <button type="button" className="ui-iconbtn" onClick={close} aria-label="Close dialog">
            <CloseIcon size={14} />
          </button>
        </header>

        <div className="ui-modal-body">{children}</div>

        {footer && <footer className="ui-modal-foot">{footer}</footer>}
      </Tag>
    </div>,
    document.body,
  )
}
