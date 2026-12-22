// ── The signed-in user's own profile ─────────────────────────
// GET/PATCH /user/me and PUT/DELETE /user/me/avatar. Each answers with
// {userId, name, email, avatarPath}. The email is how the person signs
// in and is never editable.

import { request } from './client'
import { API_BASE_URL } from './config'

/** A server `avatarPath` as a URL an <img> can load; none stays null. */
export function avatarUrl(path) {
  return path ? `${API_BASE_URL}${path}` : null
}

export function getProfile() {
  return request('/user/me')
}

export function updateName(name) {
  return request('/user/me', { method: 'PATCH', body: { name } })
}

/** @param {Blob} blob a JPEG or PNG, at most 2 MB */
export function uploadAvatar(blob) {
  const form = new FormData()
  form.append('file', blob, 'avatar.jpg')
  return request('/user/me/avatar', { method: 'PUT', body: form })
}

export function removeAvatar() {
  return request('/user/me/avatar', { method: 'DELETE' })
}

/**
 * The signed-in user with the server's profile merged in. The email is
 * left exactly as it was (the guide is remembered under it). Returns
 * `user` itself when nothing changes, because effects depend on it.
 */
export function withProfile(user, profile) {
  if (!user || !profile || typeof profile !== 'object' || profile.userId == null) return user
  // Never take on another account's details, whatever token fetched them.
  if (user.userId != null && user.userId !== profile.userId) return user
  if (profile.email && user.email && profile.email.toLowerCase() !== user.email.toLowerCase()) return user
  const next = {
    name: profile.name || user.name,
    userId: profile.userId,
    avatarUrl: avatarUrl(profile.avatarPath),
  }
  const same = Object.keys(next).every(key => key in user && user[key] === next[key])
  return same ? user : { ...user, ...next }
}
