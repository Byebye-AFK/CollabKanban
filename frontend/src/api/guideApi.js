// ── First-time guide (persisted locally) ─────────────────────
// Which parts of the guide each person has already seen, in this browser.
// The server does not record who is new, so everyone sees each part once
// per browser. Kept per user, so two people sharing a computer both get it.

export const GUIDE_KEY = 'kanban_guide_seen'

// Also remembered here, so that where storage is unavailable the guide
// still shows only once per page load.
const seenThisLoad = new Set()

const userKey = user => user?.email?.toLowerCase() || 'unknown'

function readSeen() {
  try {
    const map = JSON.parse(localStorage.getItem(GUIDE_KEY))
    return map && typeof map === 'object' && !Array.isArray(map) ? map : {}
  } catch {
    return {}
  }
}

/** @param {'home'|'board'} part */
export function hasSeenGuide(user, part) {
  const key = userKey(user)
  return seenThisLoad.has(`${key}/${part}`) || readSeen()[key]?.[part] === true
}

/** Records a part as seen, or with `seen` false, offers it again. */
export function setGuideSeen(user, part, seen = true) {
  const key = userKey(user)
  if (seen) seenThisLoad.add(`${key}/${part}`)
  else seenThisLoad.delete(`${key}/${part}`)
  try {
    const map = readSeen()
    localStorage.setItem(GUIDE_KEY, JSON.stringify({ ...map, [key]: { ...map[key], [part]: seen } }))
  } catch { /* storage unavailable — the guide is a nicety, never a failure */ }
}
