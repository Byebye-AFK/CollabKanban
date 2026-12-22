# UserSpace

## Overview
User accounts: the `Users` JPA entity, its repository, and a service and REST
controller under `/user` for signup, account deletion and email/password login
(which issues a JWT).

## Interface
- `UserController` (`@RequestMapping("user")`):
  - `POST /user/add` (public): body `CreateUserReq {name, email, password}`.
    200 with the same shape and `password: null`. 400 if any field is blank,
    409 "An account with that email already exists".
  - `DELETE /user/delete/{userId}` (needs a token): 200 with
    `CreateUserReq {name, email, password: null}` of the deleted account.
    403 "You can only delete your own account" when `userId` is not the
    caller's id, 404 "User not found" when the caller's own row is gone.
  - `POST /user/login` (public): body `UserAuthReq {email, password}`. 200 with
    the JWT as a plain `String`. 400 if a field is blank, 401
    "Wrong email or password" for bad credentials.
- `ProfileController` (`user/me`, needs a token; always the caller's own
  account). Each answers 200 `{userId, name, email, avatarPath}`:
  - `GET /user/me`.
  - `PATCH /user/me`: body `{name}`; anything else is ignored. 400 for a bad
    name.
  - `PUT /user/me/avatar`: multipart part `file` (JPEG or PNG, up to 2 MB).
    400 unreadable or over 16 megapixels, 413 too large, 429 over 10 uploads
    in 10 minutes or too many being processed.
  - `DELETE /user/me/avatar`: also 200 when there was no picture.
- `AvatarController`: `GET /avatars/{token}` (public): 200 `image/jpeg`,
  256x256, cacheable for a year; 404 for an unknown or replaced token.
- `ProfileService`, `ProfileNames` (name rules), `AvatarImages` (decode, crop,
  re-encode), `ExifOrientation`, `AvatarRateLimiter` (in memory, per
  instance), `UserAvatar`/`UserAvatarRepo` (table `user_avatars`).
- `UserService` (constructor-injected `UserRepo`, `AuthenticationManager`,
  `JwtService`, `WorkspaceAccess`): `addUser(CreateUserReq)`,
  `deleteUser(Long)`, `verifyUser(UserAuthReq)` (returns the token or throws),
  `getuser(HttpServletRequest)` (legacy helper; prefer
  `WorkspaceAccess.currentUser()`).
- `Users` (`@Entity`, default table name):
  - `userId`: `@Id`, IDENTITY.
  - `name`: `nullable=false`.
  - `email`: `unique=true, nullable=false`.
  - `avatarToken`: unique, nullable UUID naming the current picture;
    `avatarPath()` turns it into `/avatars/{token}`.
  - `password`: BCrypt hash, or null (Google sign-in only).
  - `emailVerified`: true once a Google sign-in proved who owns the email.
    Password signup leaves it false.
  - `tokenVersion`: tokens issued for another version are rejected (see
    [`../authentication/README.md`](../authentication/README.md)).
  - `memberships`: `@OneToMany(mappedBy="user", cascade=ALL)`, a
    `List<WorkspaceMembers>`.
  - `teams`: `@OneToMany(mappedBy="members", cascade=ALL)`, a
    `List<TeamMembers>`.
- `UserRepo extends JpaRepository<Users, Long>`: `findByuserId(Long)`,
  `findByname(String)`, `findByemail(String)`, `lockByEmail(String)`
  (`PESSIMISTIC_WRITE`), `findTokenVersion(Long)`.

## Invariants
- Passwords are hashed with `BCryptPasswordEncoder` at strength 12 before they
  are saved, and no response ever carries a password.
- `addUser` checks `findByemail` first and answers 409. The unique column is the
  backstop for two signups racing past that check; the resulting
  `DataIntegrityViolationException` is also a 409 (see
  [`../Errors/README.md`](../Errors/README.md)).
- `deleteUser` is `@Transactional`. It compares the path id with
  `WorkspaceAccess.currentUser().getUserId()` **before** looking the row up, so
  a caller cannot probe which ids exist. Errors are thrown as
  `ResponseStatusException`, never wrapped.
- `verifyUser` authenticates through `AuthenticationManager`; any
  `AuthenticationException` (bad password, unknown email) becomes a 401. There
  is no sentinel return value.
  The token carries the version of the row the password was checked against.
- `getuser` answers 401 for a missing header, a header without `Bearer `, an
  unparsable or no longer valid token, or an unknown email.

- A profile name is NFC, trimmed, 1 to 50 code points, without control, bidi
  or invisible format characters (ZWJ/ZWNJ inside a name are kept). Signup and
  OAuth do not apply these rules.
- Image bytes are read only by `GET /avatars/{token}`. Deleting an account
  removes its picture (FK ON DELETE CASCADE).
- `ProfileController` puts `message` in its own error bodies; Spring Boot's
  default error JSON does not include it.

## Side Effects
- `addUser`: BCrypt hashing, then inserts a `Users` row.
- `deleteUser`: deletes the `Users` row. `cascade=ALL` also removes the user's
  `WorkspaceMembers` and `TeamMembers` rows.
- `verifyUser`: creates a JWT through `authentication/JwtService`.

## Verification
- Unit tests: `src/test/java/com/collabKanban/Kanban/UserSpace/UserServiceTest.java`
- Run: `mvn test` (from the repository root)
