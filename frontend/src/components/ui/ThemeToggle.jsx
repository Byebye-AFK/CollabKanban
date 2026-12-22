import React from 'react'
import { MoonIcon, SunIcon } from '../shell/icons'
import { useTheme } from '../../hooks/useTheme'

/** Switches the whole site between light and dark. The icon shows where it goes. */
export default function ThemeToggle({ className = '' }) {
  const { isDark, toggleTheme } = useTheme()
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <button
      type="button"
      className={`ui-iconbtn ${className}`.trim()}
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      {isDark ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}
