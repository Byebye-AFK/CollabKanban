// The signed-in user, for the pieces that are too deep to hand props to:
// the profile menu in every page header, and lists that show your own
// picture. App provides it once; without a provider everything that
// reads it falls back to showing what it was given.

import { createContext, useContext } from 'react'

/**
 * @type {React.Context<null | {
 *   user: object|null,
 *   onSignOut: () => void,
 *   startProfileSave: () => {canSend: () => boolean, apply: (profile: object) => void},
 *   reloadProfile: () => void,
 * }>}
 */
export const ProfileContext = createContext(null)

export function useProfile() {
  return useContext(ProfileContext)
}

/**
 * Returns a function that brings a listed person up to date when they
 * are you, so an edited name or picture shows without reloading the list.
 */
export function useLivePerson() {
  const user = useContext(ProfileContext)?.user
  return person => {
    const isMe = user?.userId != null && person.userId === user.userId && 'avatarUrl' in user
    return isMe ? { ...person, name: user.name, avatarUrl: user.avatarUrl } : person
  }
}
