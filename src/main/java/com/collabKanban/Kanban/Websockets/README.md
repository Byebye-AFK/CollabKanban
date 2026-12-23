# Websockets

## Overview
Receive-only STOMP over a native WebSocket. The broker is Spring's in-memory
simple broker, with no external relay. The server publishes; clients only
subscribe. Live board updates are sent from
[`../Card/README.md`](../Card/README.md) (`CardMoveBroadcaster`), not from
this package, and `{"change": …}` hints from `Boards/BoardChangeBroadcaster`
(cards, columns, whiteboard). All writes go over REST.

## Interface
- `WebSocketConfig.registerStompEndpoints`: STOMP endpoint `/ws`, no SockJS,
  `setAllowedOrigins("http://localhost:5173")` (the same single origin REST
  CORS allows).
- `WebSocketConfig.configureMessageBroker`: `enableSimpleBroker("/topic")`. No
  application destination prefix, because there are no `@MessageMapping`
  handlers.
- `WebSocketConfig.configureClientInboundChannel`: registers
  `StompAuthInterceptor`.
- `StompAuthInterceptor` (`ChannelInterceptor`):
  - `CONNECT` / `STOMP`: requires the native header
    `Authorization: Bearer <jwt>`. The email comes from
    `JwtService.extractUserName`, the user from `MyuserDetailsService`, and
    `JwtService.validateToken` must pass. The session user is then set to a
    `UsernamePasswordAuthenticationToken` whose principal is `DetailsOfUser`.
    A missing or invalid token (including `JwtException` and
    `UsernameNotFoundException`) throws `MessageDeliveryException`, which makes
    Spring send an ERROR frame and close the session.
  - `SUBSCRIBE`: allowed only to `/topic/board/{boardId}`, and only when the
    session user is a manager of that board's workspace or on its team
    (`BoardRepo.findById` + `AccessPolicy.canReadBoard`). Any other
    destination, an unknown board or a non-member throws `AccessDeniedException`.
  - `SEND`: always rejected with `AccessDeniedException`. Without this, a SEND
    to `/topic/...` would go straight to every subscriber.
  - Other frames (heartbeats, `UNSUBSCRIBE`, `DISCONNECT`) pass through.

## Invariants
- `/ws/**` is public in `authentication/Security` so the handshake can happen;
  `JwtFilter` never sees STOMP frames. The interceptor is the only check on the
  socket.
- `WorkspaceAccess` is not used here: STOMP frames have no HTTP
  SecurityContext, so the user comes from the STOMP session.
- `Board.workspace` is an eager `@ManyToOne`, so the membership check needs no
  open persistence session.
- The simple broker keeps no history. A subscriber that reconnects misses
  every message sent while it was disconnected; the frontend refetches the
  board after a reconnect.
- The frontend (`frontend/src/api/socket.js`) sets the CONNECT header in
  `beforeConnect`, so every reconnect sends the current `localStorage.jwt_token`.

## Side Effects
- Read-only database lookups (user, board, workspace role) on CONNECT and
  SUBSCRIBE. Rejections are logged at DEBUG through SLF4J.

## Verification
- Unit tests: `src/test/java/com/collabKanban/Kanban/Websockets/StompAuthInterceptorTest.java`
- Run: `mvn test` (from the repository root)

## Outbound frame guard (stale subscriptions)
`BoardFrameGuard` is a `ChannelInterceptor` on the client *outbound* channel. For every MESSAGE frame to
`/topic/board/{id}` it re-checks `AccessPolicy.canReadBoard` for the session's user (found through
`StompSessionUsers`, filled on CONNECT) and drops the frame when the answer is no, so a removed member stops
receiving updates while their socket is still open. Decisions are cached per (session, board) for 15 seconds;
`AccessChangedEvent` (published after commit when a member is removed or re-roled, a manager is removed, a
team, board, workspace or account is deleted) evicts the affected user's entries at once. Tests:
`BoardFrameGuardTest`.

It also drops every frame to a session that connected before the account's `token_version` changed (a Google
sign-in claimed the account, see [`../authentication/README.md`](../authentication/README.md)). Claiming publishes
`AccessChangedEvent`, so this applies from the next frame; on another server instance, within the 15 second cache.
The connection itself stays open but receives no board updates, and a new `SUBSCRIBE` on it is refused.
