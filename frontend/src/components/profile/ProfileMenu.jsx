import React, { useCallback, useId, useRef, useState } from 'react'
import Avatar from '../Avatar'
import EditProfileModal from './EditProfileModal'
import { useDismiss } from '../../hooks/useDismiss'
import { useTheme } from '../../hooks/useTheme'
import { useProfile } from '../../context/profileContext'
import '../../styles/profile.css'

/**
 * Your picture at the right end of the page header: name, email, "Edit
 * profile" and "Sign out". On small screens the menu also carries the
 * theme switch, which the header has no room for there.
 * Renders nothing when nobody is signed in.
 */
export default function ProfileMenu() {
  const profile = useProfile()
  const [isOpen, setOpen] = useState(false)
  const [isEditing, setEditing] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)
  const menuId = useId()
  const { isDark, toggleTheme } = useTheme()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(rootRef, isOpen, close)

  const user = profile?.user
  if (!user) return null

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && isOpen) buttonRef.current?.focus()
  }

  // Only a server that has sent the profile can save changes to it.
  const canEdit = user.userId != null

  const toggle = () => {
    // A load that failed in passing gets another go, without a page reload.
    if (!isOpen && !canEdit) profile.reloadProfile?.()
    setOpen(!isOpen)
  }

  const edit = () => {
    // The dialog returns focus to whatever had it when it opened.
    buttonRef.current?.focus()
    close()
    setEditing(true)
  }

  return (
    <div className="profile" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        type="button"
        ref={buttonRef}
        className="profile-btn"
        aria-label="Your profile"
        title="Your profile"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={toggle}
      >
        <Avatar name={user.name} src={user.avatarUrl} size={24} decorative />
      </button>

      {isOpen && (
        <div className="ui-menu profile-menu" id={menuId} role="group" aria-label="Profile">
          <div className="profile-who">
            <span className="profile-name">{user.name}</span>
            {user.email && <span className="profile-email">{user.email}</span>}
          </div>
          <div className="ui-menu-sep" />
          {canEdit && <button type="button" onClick={edit}>Edit profile</button>}
          <button type="button" className="profile-theme" onClick={toggleTheme}>
            {isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          </button>
          <button type="button" onClick={() => { close(); profile.onSignOut() }}>Sign out</button>
        </div>
      )}

      {isEditing && <EditProfileModal onClose={() => setEditing(false)} />}
    </div>
  )
}
