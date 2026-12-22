import React from 'react'
import { Chevron } from './icons'
import ThemeToggle from '../ui/ThemeToggle'
import ProfileMenu from '../profile/ProfileMenu'
import { useProfile } from '../../context/profileContext'

/**
 * The thin bar across the top of the main panel: breadcrumb, and a
 * slot on the right for the page's own controls, then the theme toggle and
 * your profile menu. Its left padding leaves
 * room for the fixed CollabKanban logo that toggles the sidebar (see
 * SidebarLogo), so the breadcrumb is never covered.
 *
 * @param {Array<string|{label: string, onClick?: Function}>} crumbs
 *   the trail, last item being the current page
 */
export default function PageHeader({ crumbs = [], children }) {
  // Signed in, small screens move the theme switch into the profile menu.
  const hasUser = Boolean(useProfile()?.user)
  const items = crumbs.map(c => (typeof c === 'string' ? { label: c } : c))

  return (
    <header className="app-header">
      <nav className="app-crumbs" aria-label="Breadcrumb">
        {items.map((item, i) => {
          const isLast = i === items.length - 1
          return (
            <React.Fragment key={`${item.label}-${i}`}>
              {i > 0 && <Chevron size={12} className="app-crumb-sep" />}
              {item.onClick && !isLast ? (
                <button className="app-crumb" onClick={item.onClick}>{item.label}</button>
              ) : (
                <span
                  className={`app-crumb${isLast ? ' is-now' : ''}`}
                  aria-current={isLast ? 'page' : undefined}
                  title={item.label}
                >
                  {item.label}
                </span>
              )}
            </React.Fragment>
          )
        })}
      </nav>

      <div className="app-header-right">
        {children}
        <ThemeToggle className={hasUser ? 'app-header-theme' : ''} />
        <ProfileMenu />
      </div>
    </header>
  )
}
