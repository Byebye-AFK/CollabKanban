# authentication

## Overview
Stateless Spring Security setup. Requests carry an HS256 JWT bearer token,
which `JwtFilter`/`JwtService` check. Users load by email through
`MyuserDetailsService`, wrapped in `DetailsOfUser`. Google OAuth2 login goes
through `OauthService`, which creates the user on first login (or claims an
unverified account, see below) and redirects to the SPA with a JWT in the URL
fragment.

## Configuration
| Property | Env var | Default | Meaning |
|---|---|---|---|
| `jwt.secret` | `jwtsecret` | blank | Base64 HMAC key, at least 32 decoded bytes. Blank: a random key is generated at startup and a WARN is logged (tokens die on restart). Set but invalid or too short: startup fails. |
| `app.frontend-url` | `frontendurl` | `http://localhost:5173` | Base URL `OauthService` redirects to. A trailing `/` is stripped; blank fails startup. |

Generate a key with `openssl rand -base64 32`.

## Interface
- `Security` (`@Configuration @EnableWebSecurity`):
  - `filterChain`:
    - `permitAll` on exactly `/user/add`, `/user/login`, `/oauth2/**`,
      `/login/oauth2/**`, `/ws/**` and `/error`, plus GET/HEAD
      `/actuator/health` (also with a trailing slash, and the `/liveness` and
      `/readiness` probes under it) for uptime pingers (only `{"status":"UP"}` or 503
      `DOWN`; no other actuator endpoint is exposed), and GET `/avatars/*`
      (profile pictures; the unguessable URL is the permission). Every other request,
      `/user/delete/{id}` included, must be authenticated.
    - `oauth2Login` with `OauthService` as its success handler.
    - `JwtFilter` added before `UsernamePasswordAuthenticationFilter`.
    - The entry point is `SessionEntryPoint` (replacing `HttpStatusEntryPoint`),
      so an unauthenticated request gets a 401, not a redirect. The body is
      the `GlobalExceptionHandler` JSON shape
      `{timestamp, status, error, message:"Please sign in again",
      code:"SESSION_INVALID", path:null}`. `path` is always null so URLs that
      may carry secrets (future invite tokens) are never echoed.
  - `authenticationProvider`: `DaoAuthenticationProvider(MyuserDetailsService)`
    with `BCryptPasswordEncoder(12)`.
  - `authenticationManager`.
  - `corsConfigurationSource`:
    - Origin: `http://localhost:5173` (still hard-coded here).
    - Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS.
    - Headers: `*`; credentials allowed; `Authorization` and `X-Request-Id` exposed.
    - `maxAge` 3600, registered for `/**`.
- `JwtService(@Value("${jwt.secret:}") String secret)`:
  - `generateToken(Users)`: subject = email, claims `uid` = user id and `tv` =
    `token_version`, `issuedAt` = now, expiry = now + 24h. A blank email throws `IllegalArgumentException`.
  - `extractUserName(String token)`: throws a JJWT `JwtException` for a bad
    signature, malformed or expired token, and `IllegalArgumentException` for
    an empty one.
  - `validateToken(String token, DetailsOfUser)`: returns `false` for a null
    token, null details, a null user or a null email, and when `tv` or `uid`
    does not match the account.
- `JwtFilter extends OncePerRequestFilter`: `doFilterInternal`.
- `RequestIdFilter extends OncePerRequestFilter` (highest precedence): uses the
  incoming `X-Request-Id` if it matches `[A-Za-z0-9._-]{1,64}`, else a random
  UUID. Puts it in the MDC key `requestId` (printed by
  `logging.pattern.level`), echoes it in the `X-Request-Id` response header and
  clears the MDC afterwards. It also runs on the `/error` dispatch, reusing the
  id from the first pass (kept in a request attribute).
- `SessionEntryPoint implements AuthenticationEntryPoint`: the 401 described
  above.
- `MyuserDetailsService implements UserDetailsService`:
  `loadUserByUsername(String email)`, throws `UsernameNotFoundException` for a
  blank or unknown email. `isStillCurrent(Users)` tells an open socket whether
  the account's token version is still the one it connected with.
- `DetailsOfUser implements UserDetails`:
  - `getUser()` returns the wrapped `Users` (other packages read the caller
    from it).
  - Its only authority is `"USER"`.
  - `getUsername()` returns the user's *name*; `getEmail()` returns the email.
  - All account-status flags return `true`.
- `OauthService implements AuthenticationSuccessHandler`:
  `onAuthenticationSuccess`.
- `GoogleAccountService`: `signIn(email, newAccountName)` finds, claims or
  creates the account, in one transaction with the row locked.

## Invariants
- CSRF is disabled, sessions are `STATELESS`, and CORS uses the
  `corsConfigurationSource` bean.
- `JwtFilter` reads only the `Authorization` header. It uses the header only
  when it starts with `"Bearer "` and the `SecurityContext` is not already
  authenticated.
- Any `JwtException`, `IllegalArgumentException` or
  `UsernameNotFoundException` while parsing the token or loading the user is
  logged at DEBUG and swallowed: the request continues unauthenticated, and
  nothing is set in the `SecurityContext`. So a malformed, expired,
  foreign-key or deleted-user token gets the entry point's 401 on protected
  routes, while public routes (login, signup) still work with a stale header.
- `validateToken` requires `subject == userDetails.getEmail()` and an
  expiration that has not passed. Expired tokens are normally already
  rejected by the parser (and so by the filter's catch).
- Password signup does not prove that the person owns the email, so such an
  account has `email_verified = false`. The first Google sign-in to it claims
  it: the password is cleared, `email_verified` becomes true and
  `token_version` goes up by one, so whoever registered the email first loses
  password and token access. It is logged as `account_claimed user=<id>`; no
  response says so. The account's name, workspaces, teams and invite links stay.
- A token is accepted only when its `tv` equals the account's current
  `token_version` and its `uid` is the account's id. Tokens from before these
  claims existed have neither: they count as version 0, the version V4 gave
  existing accounts. New accounts start at version 1.
- The signing key is fixed for the life of the process. With `jwtsecret` set,
  tokens survive restarts and are valid across instances that share the key.
- `MyuserDetailsService` never returns `DetailsOfUser(null)` and does not wrap
  repository exceptions. An unknown email on password login becomes
  `BadCredentialsException` in `DaoAuthenticationProvider` (a 401), and so does
  any password for an account that has none.
- OAuth users without an `email` attribute, or whose `email_verified` attribute
  is explicitly false (Boolean or text), get a 401 and no token.

## Side Effects
- `OauthService`: when no account has the email, it inserts a verified `Users`
  row with no password (and tries once more if a signup or another sign-in
  inserted the same email first). The name is the OAuth `name` attribute,
  falling back to the part of the email before `@`, then to the whole email.
  A verified user is never modified, and the name of an existing user never is.
  It then calls
  `sendRedirect("<app.frontend-url>/oauth2/callback#token=<jwt>")`. The token is
  in the fragment, so it is not sent to any server or in a Referer header; the
  SPA (`frontend/src/api/authApi.js` `consumeOauthCallback`) reads it and wipes
  it from the address bar.
- `JwtFilter`: puts a `UsernamePasswordAuthenticationToken` (with
  `WebAuthenticationDetailsSource` details) into the `SecurityContextHolder`
  for a valid token.
- `JwtService`: logs a WARN at startup when it has to generate a key.

## Verification
- Run: `mvn test` (from the repository root). Unit tests (no Spring context)
  live in `src/test/java/com/collabKanban/Kanban/authentication/`.
  `AccountClaimIntegrationTest` (needs PostgreSQL) runs the account-claiming
  attack over HTTP and a real WebSocket.
