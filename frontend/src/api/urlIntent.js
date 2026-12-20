// ── URL intents ─────────────────────────────────────────────────
// There is no router, so the few URLs the app understands are read here once
// at startup: the OAuth callback, an invite link, and a board deep link.

// Kept in sessionStorage: it lasts the tab (a Google sign-in redirects within
// it) and is gone when the tab closes, so a token is not left on disk.
const INVITE_KEY = 'kanban_pending_invite'
const INVITE_MAX_AGE_MS = 60 * 60 * 1000
// Opaque URL-safe token, 20-128 chars. Anything else is rejected before it is
// stored or ever sent to the server.
const INVITE_TOKEN = /^[A-Za-z0-9_-]{20,128}$/

/** The address of a board, as pushed to history when it opens. */
export function boardPath(boardId) {
  return `/board/${boardId}`
}

function parseBoardId(pathname) {
  const match = /^\/board\/(\d+)\/?$/.exec(pathname)
  if (!match) return null
  const id = Number(match[1])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function saveInvite(token) {
  try {
    sessionStorage.setItem(INVITE_KEY, JSON.stringify({ token, savedAt: Date.now() }))
  } catch {
    // Storage blocked: the invite is lost on reload, but the page still works.
  }
}

/**
 * Works out what the current URL asks for. An invite is stored and the
 * address bar reset to "/" immediately, so the token does not linger in the
 * URL, history, or a screenshot. The oauth case is left to consumeOauthCallback.
 *
 * @param {Location} [loc]
 * @returns {{type:'oauth'}|{type:'invite',token:string}|{type:'invalid-invite'}|{type:'board',boardId:number}|{type:'none'}}
 */
export function readUrlIntent(loc = window.location) {
  const { pathname, hash } = loc

  if (pathname === '/oauth2/callback') return { type: 'oauth' }

  if (pathname === '/invite' || pathname === '/invite/') {
    const token = hash.replace(/^#/, '')
    window.history.replaceState({}, '', '/')
    if (!INVITE_TOKEN.test(token)) return { type: 'invalid-invite' }
    saveInvite(token)
    return { type: 'invite', token }
  }

  const boardId = parseBoardId(pathname)
  if (boardId) return { type: 'board', boardId }

  return { type: 'none' }
}

export function clearPendingInvite() {
  try {
    sessionStorage.removeItem(INVITE_KEY)
  } catch {
    // Nothing stored to clear.
  }
}

/** The saved invite token, only while it is under an hour old; else null. */
export function readPendingInvite() {
  let saved = null
  try {
    saved = JSON.parse(sessionStorage.getItem(INVITE_KEY))
  } catch {
    saved = null
  }
  const valid =
    saved &&
    typeof saved.token === 'string' &&
    typeof saved.savedAt === 'number' &&
    Date.now() - saved.savedAt < INVITE_MAX_AGE_MS
  if (!valid) {
    clearPendingInvite()
    return null
  }
  return saved.token
}

// ── Pending board ───────────────────────────────────────────────
// A board link opened while signed out has to survive the sign-in, and a
// Google sign-in is a full-page redirect, so memory is not enough.
// sessionStorage lasts the tab and is gone when it closes.
const BOARD_KEY = 'kanban_pending_board'

export function savePendingBoard(boardId) {
  try {
    sessionStorage.setItem(BOARD_KEY, String(boardId))
  } catch {
    // Storage blocked: the deep link is lost across a redirect, nothing else.
  }
}

/** Returns the saved board id (a positive integer) or null, and clears it. */
export function takePendingBoard() {
  try {
    const raw = sessionStorage.getItem(BOARD_KEY)
    sessionStorage.removeItem(BOARD_KEY)
    return parseBoardId(`/board/${raw}`)
  } catch {
    return null
  }
}
