import React, { forwardRef } from 'react'
import { Chevron } from './icons'

/**
 * The arrow tab on the sidebar's edge: › opens the drawer, ‹ closes it.
 *
 * It rides along the drawer's edge, so it sits right where the hand
 * goes to put the drawer away.
 */
const SidebarToggle = forwardRef(function SidebarToggle({ isOpen, controls, onToggle }, ref) {
  const label = isOpen ? 'Close sidebar' : 'Open sidebar'
  return (
    <button
      ref={ref}
      type="button"
      className={`app-sidebar-toggle${isOpen ? ' is-open' : ''}`}
      onClick={onToggle}
      aria-expanded={isOpen}
      aria-controls={controls}
      aria-label={label}
      title={label}
    >
      <Chevron size={14} />
    </button>
  )
})

export default SidebarToggle
