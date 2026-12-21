import React, { forwardRef } from 'react'

/**
 * The CollabKanban logo, which is also the sidebar's toggle.
 *
 * One button, fixed at the top left and above the drawer, so it is in the
 * same place whether the drawer is open or closed (the drawer leaves room
 * for it instead of drawing its own copy). The visible text is part of the
 * accessible name, so voice control by "CollabKanban" works.
 */
const SidebarLogo = forwardRef(function SidebarLogo({ isOpen, controls, onToggle }, ref) {
  const action = isOpen ? 'close sidebar' : 'open sidebar'
  return (
    <button
      ref={ref}
      type="button"
      className="app-brand"
      onClick={onToggle}
      aria-expanded={isOpen}
      aria-controls={controls}
      aria-label={`CollabKanban, ${action}`}
      title={action.charAt(0).toUpperCase() + action.slice(1)}
    >
      <span className="app-brand-mark" aria-hidden="true"><i /><i /><i /></span>
      <span className="app-brand-name">CollabKanban</span>
    </button>
  )
})

export default SidebarLogo
