## Login Rate Limit and Lockout (Release A, slice A1) [Built 9 Dec 2026, on branch release-a1-login-lockout]

Part of Release A (plan: `docs/roadmap/release-a-security.md` on branch `release-a-security-plan-v2`). Stops password guessing on the
shop login, tells the owner, and lets an admin unlock.

### Rules (all in `WTF.Calculations/Security/LoginLockoutRules`)

- 5 wrong passwords within 15 minutes lock the typed username for 15 minutes. The count is by the typed name (trimmed, lower
  case), whether or not the name exists, so a lock never shows which names are real. The 5th failure already answers "locked".
- The right password is refused during a lock. A right password after the lock ends starts a fresh count.
- Change password uses the same count (keyed by the signed-in username). The manager approval in A2 will use it too.
- An address limit of 20 sign-in tries a minute (`auth-login-policy`, times `RateLimiting:Multiplier`), 429 with `Retry-After`.
- A lock does not sign out sessions that are already open. Offline POS sessions are untouched.

### What was built

- `dbo.LoginAttempts` (script `tools/sql/20270106_add_login_attempts.sql`, idempotent): `UsernameKey`, `IpAddress`, `AttemptedAt`,
  `Succeeded`, `UserId`, `ClearedAt`. No `TenantId` (a login happens before the shop is known; the global-table test forbids it).
  Rows older than 30 days are deleted by `LoginAttemptCleanup` (every 6 hours). Tries refused during a lock are not stored.
- `LoginThrottle` (`ILoginThrottle`) is the one place that checks and records. `LoginHandler` runs a dummy BCrypt check for
  unknown names so timing does not show whether a name exists.
- `POST /api/auth/login`: 200, 401 `{ "code": "invalid_credentials" }`, 429 `{ "code": "locked", "retryAfterSeconds": n }` with
  `Retry-After`. `POST /api/users/{id}/unlock` (needs `users.write`, audit `UserUnlocked`); the Platform Admin password reset also
  clears the lock. The Users list/by-id carry `isLocked` and `lockedUntil`; the paged list takes `isLocked` and counts a `locked` facet.
- Audit: `UserLoginFailed` (existing users only), `UserLocked`, `UserUnlocked`. Passwords are never logged.
- Notification: kind `UserLocked`, always-on group `security` (cannot be muted), sent once per lock to people with `users.write`
  (not the locked person); wording in `WTF.Calculations/Security/SecurityAlertRules`; the row opens the user editor.
- Login page: amber message, live countdown, Sign In off until it ends. Users list: Locked badge, Locked status chip, Unlock
  button in the editor with a confirm dialog.
- Staging seed: cashier Ana Reyes is locked (five tries dated a few hours ahead so the lock is still there at a later demo),
  with audit rows, two bell rows each for the owner and manager, and a few days of ordinary sign-ins for the team.

### Client address behind the host

`Program.cs` has an off-by-default `ForwardedHeaders` setting: `ForwardedHeaders:Enabled` (true to trust `X-Forwarded-For`, last
value only, `ForwardLimit` 1), `ForwardedHeaders:KnownProxies` and `ForwardedHeaders:KnownNetworks` (lists) to restrict who may
send it. To check what address the API sees on staging, sign in once and read `IpAddress` of the newest `UserLogin` row in the Audit
Log (or `dbo.LoginAttempts`): if it is the same address for every shop and looks like the host proxy, switch the setting on.
The per-username lock does not depend on it; the address limit is only a net.

### Deploy steps

Run `20270106_add_login_attempts.sql` on the database, then `tools\dbsync.bat` (the scaffold regenerates `LoginAttempt.cs` and the
`WTFDbContext` mapping; the cloud build hand-wrote both in scaffold style so it compiles). Nothing changes for users until they mistype.

## Platform lock and unlock (branch `release-a-platform-unlock`)

- Before this there was no way for the Platform Admin to stop one person. A shop admin can deactivate a person (`Users.IsActive`,
  the shop can undo it), the Platform Admin can suspend a whole shop, and the 15 minute lock after wrong passwords is automatic.
- New manual lock, separate from all three: `Users.PlatformLockedAt` and `Users.PlatformLockReason`
  (`tools/sql/20270115_add_user_platform_lock.sql`, run on .\SQLEXPRESS, then `tools\dbsync.bat`). Works on any shop person,
  including owners and admins. The shop cannot see or undo it.
- `POST /api/platform/tenants/{id}/users/{userId}/lock` (reason, 5 to 200 characters on screen) revokes the refresh tokens and the
  permission cache drops them within a request, so open sessions end at once. A right password gets "This account is locked by
  support" instead of a token.
- `POST .../unlock` removes the platform lock and also clears the wrong-password lock (`ILoginThrottle.UnlockAsync`).
- Audit: platform log actions `UserLocked` and `UserUnlocked` (with the reason). The People tab shows "Locked by support" with the
  reason, an amber "Wrong passwords" chip while the automatic lock runs, and Lock / Unlock buttons.
- Staging seed: cashier Ramon Aguilar is locked by support, with the platform log row.
