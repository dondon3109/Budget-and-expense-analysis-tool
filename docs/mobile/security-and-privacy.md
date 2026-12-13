# Mobile security and privacy threat model

## Assets

- Supabase access and refresh tokens.
- SQLCipher database key and encrypted user workspace.
- Financial records, descriptions, account/category names, imported file content, assistant content, and conflict versions.
- Tenant mapping, plan state, sync cursor, and outbox operations.

## Trust boundaries

- The device and mobile UI are untrusted for authorization.
- Supabase authenticates identity; the Worker verifies the token and derives the tenant.
- The Worker/D1 boundary owns plan and financial invariants.
- SecureStore protects small secrets through Android Keystore/Apple Keychain; SQLCipher protects the financial database at rest.
- NetInfo and background schedulers are availability hints only.

## Threats and controls

| Threat                                           | Required control                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Service or deployment secrets extracted from app | Ship only public URL and Supabase publishable key; validate build config; scan bundles and logs                                                                                                                                                                                                                                                                                                        |
| Cross-user data after account switch             | Subject-scoped database/key names, close-before-open transition, clear observers/caches; Worker identity assertion gates sync, not local reads                                                                                                                                                                                                                                                         |
| Plaintext local finance                          | SQLCipher enabled in both native targets; set key before schema access; verification test reads file bytes/native SQLite without key                                                                                                                                                                                                                                                                   |
| Database key in backups                          | SecureStore configuration plus platform backup exclusions; database files excluded from unsafe cloud/device transfer paths                                                                                                                                                                                                                                                                             |
| Token leakage                                    | SecureStore-backed session persistence, no logs/breadcrumbs/screenshots, redacted network diagnostics; the live voice socket opens with a single-use 60-second ticket, never an access token in the URL                                                                                                                                                                                                |
| External app drives the mic widget               | `MicWidgetVoiceActivity` and `MicWidgetLogService` are not exported, so only this app's own widget PendingIntent (same UID) can launch the capture and only that activity can start the logging task; the activity holds no permission and writes nothing itself                                                                                                                                       |
| Locked phone logs by widget                      | The widget saves entries without the app lock, because it opens no screen. It can only add income and expense rows through the normal local mutation and outbox path; it reads nothing back, and its notification never names amounts or descriptions                                                                                                                                                  |
| Unlocked phone opens the finance app             | Optional per-subject 6-digit PIN; lock screen on cold start and after 60 seconds in the background; salted hash in SecureStore, never the PIN; attempt cooldown; forgetting it means signing out, which respects the unsynced-changes guard; optional biometric unlock, any enrolled fingerprint, face, or iris (no device passcode fallback), matched by the OS, so Zoption never sees biometric data |
| Client-supplied tenant or entitlement            | Strict request schemas reject tenant IDs; Worker derives both tenant and effective plan                                                                                                                                                                                                                                                                                                                |
| Replay/duplicate mutation                        | Tenant-scoped idempotency record and canonical request hash                                                                                                                                                                                                                                                                                                                                            |
| Device-clock overwrite                           | Server monotonic cursor, server timestamps, row revisions; no last-device-time-wins logic                                                                                                                                                                                                                                                                                                              |
| Half transfer                                    | One logical command and atomic local/server transactions                                                                                                                                                                                                                                                                                                                                               |
| Silent conflict loss                             | Preserve base/local/server versions and require explicit resolution                                                                                                                                                                                                                                                                                                                                    |
| Malicious import                                 | Bounded file size/rows, safe parser, no formula execution, preview before online atomic commit, no file-content logging                                                                                                                                                                                                                                                                                |
| Compromised/crashed migration                    | Versioned transactional migrations, backup generation/recovery state, fail closed without deleting readable data                                                                                                                                                                                                                                                                                       |
| Arbitrary exfiltration path                      | Allowlisted Worker base URL and typed routes only; no arbitrary HTTP/SQL/debug consoles in production                                                                                                                                                                                                                                                                                                  |
| Sensitive telemetry                              | No financial fields, tokens, names, descriptions, file contents, or assistant messages in analytics/crash breadcrumbs; crash reports carry only coarse exception types, developer source labels, message-free stack frames, and grouping tokens                                                                                                                                                        |
| Stale JWT after account deletion                 | Honor Worker `410` tombstone behavior; freeze and clear according to documented recovery state                                                                                                                                                                                                                                                                                                         |
| Rooted/jailbroken device                         | At-rest encryption and minimal exposure reduce risk but cannot guarantee secrecy on a fully compromised runtime; document limitation honestly                                                                                                                                                                                                                                                          |

## Key lifecycle

1. Generate a cryptographically random database key on first workspace creation.
2. Store only the key in SecureStore under an opaque subject-derived alias scoped by the application bundle.
3. Open SQLCipher and apply the key before any other statement.
4. Never interpolate the key into logs or error messages. Use a narrowly reviewed database-open function.
5. On deliberate local discard after safe sign-out/deletion, close the database, remove the database files, then remove the corresponding SecureStore key. If cleanup is interrupted, recovery detects and completes the same identity-scoped operation.

Supabase session storage and the database-key record use separate aliases and deletion flows.

The implemented iOS key accessibility is `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, so the key does not
migrate to another device. Android application backup is disabled. A fixed local native module applies
and verifies Apple's `isExcludedFromBackup` resource value on `Documents/SQLite` before the database
opens. It exposes no caller-selected path; failure prevents workspace access.

## Sign-out and deletion

- With no pending/conflicted work, sign-out closes the workspace and removes user-scoped local material after Supabase sign-out succeeds or a documented local-sign-out state is entered.
- A user-initiated sign-out asks Supabase to revoke the refresh token with the default `global` scope, so a copied token cannot mint further access tokens. If that request cannot reach Supabase (offline is normal on mobile), the app still clears this device with a local-scope sign-out instead of leaving the user signed in; revocation is then best-effort, and the failure is not surfaced because the user is signed out as asked. Forced paths where the account was deleted (`410`) or the identity does not match clear this device alone, because there is nothing left to revoke. An expired access token (`401`) still does that on iOS. On Android it does not: the sign-in stays until the user signs out or the phone restarts (`Settings.Global.BOOT_COUNT`). A restart clears the session and leaves the encrypted workspace on the phone.
- With unsynchronized work, the user must choose to remain signed in and sync, or deliberately discard local work after a clear irreversible-warning flow. There is no silent discard.
- Account deletion is online and high friction. Local clearing follows server `deleted` confirmation or a documented `cleanup_pending` recovery flow; a stale token cannot recreate a tenant.

## Validation evidence required before release consideration

- Demonstrate that plaintext SQLite tooling cannot read the financial database without its key.
- Inspect Android Auto Backup/data-extraction rules and iOS backup protection for database and secret artifacts.
- Search release bundles, native manifests, logs, tests, screenshots, and source for secrets and sensitive fixtures.
- Exercise two real Supabase identities and prove no local or server cross-tenant visibility.
- Exercise expired tokens, identity switch, migration corruption, interrupted cleanup, and lost sync responses.

## Crash telemetry and product events

The Android app ships operator-enabled, build-time gated crash reporting and
product events (`apps/mobile/src/telemetry`, posthog-react-native). It is
**not user opt-in**: there is no in-app consent setting today, and every
installation built with an embedded `EXPO_PUBLIC_POSTHOG_KEY` reports crashes
and product events unless the operator disables the pipeline. Properties:

- **Inert without a key.** Without `EXPO_PUBLIC_POSTHOG_KEY` at build time no
  client is constructed and no network calls are made. Local builds remain
  inert, while the Play bundle workflow fails closed when the
  key or approved regional host is missing unless the build-time kill switch
  explicitly disables telemetry.
- **Sanitized crash fields only.** The SDK's exception autocapture stays fully
  disabled because it would transmit raw error messages, which can embed
  transaction text, identifiers, or server responses. Each crash is rebuilt as
  a new error whose message is its coarse exception type (for example
  `TypeError`) and whose stack holds only frames rebuilt from code locations.
  The `Name: message` header is cut off before parsing, so a multi-line
  message cannot pass as frames; every remaining line must parse as a frame,
  and only its function name, file path (without query or fragment), line,
  and column are kept, scrubbed to a safe alphabet, at most 50 frames. It is sent as a PostHog Error Tracking `$exception`
  with a developer-controlled source label and a grouping token derived from
  the normalized frames. Raw messages, continuation lines, error causes,
  workspace contents, notes, account identifiers, and credentials are never
  attached.
- **Source maps.** Release bundles carry a PostHog debug id
  (`apps/mobile/metro.config.cjs`). When the `POSTHOG_CLI_API_KEY` secret is
  set, the Android Play Bundle workflow uploads the Hermes source map of each build,
  so PostHog resolves frames to original file, function, and line. The source
  map contains Zoption's own code, not user data.
  PostHog still adds the minimal event envelope required by its protocol,
  including ephemeral pseudonymous distinct/session identifiers and SDK
  metadata, plus the app version and build, the OS name and version (`releaseAppProperties`;
  device make, model, locale, and time zone are left off events), and the screen width and
  height. The SDK sends the device time zone with its feature flag request. Persistence is memory-only and default person properties are
  disabled. A signed-in account that tapped Allow in the usage analytics prompt
  (or turned on More, Usage analytics) is identified with the Supabase user id
  and the account email as the `email` person property (`telemetry/account-link.ts`),
  so its crashes and product events read per account; Not now keeps it anonymous; person
  profiles are `identified_only`, so a guest or signed-out launch stays on
  PostHog's memory-scoped device id. The identity waits behind the same kill
  switch as every event and is sent before the events queued ahead of it.
  Sign-out calls `reset()`. The Privacy Policy discloses this. App lifecycle events, surveys, session
  replay, console capture, and the native crash plugin are all disabled.
- **Product events carry fixed labels only.** After a completed action the
  screens send one named event (the list is in `docs/analytics.md` section
  2.4) whose properties are enum values such as the transaction kind or a
  debt type, plus row counts for an import. No amount, category, account,
  note, or other user text is sent.
- **Two kill switches, covering both crash reports and product events.**
  Remote: disabling the PostHog feature flag
  `crash-telemetry-enabled` stops reporting after the next SDK flag refresh or
  app restart; the app fails closed and sends nothing while flags are unknown
  or the flag is absent or false. Unknown is not off: what is queued at launch
  waits for the first successful flag load instead of being dropped. Build-time:
  `EXPO_PUBLIC_TELEMETRY_DISABLED=1`, passed through CI from a repository
  variable, keeps the client unconstructed in every subsequently built
  bundle; devices already installed receive it only by shipping such an
  update.
- **Fail-safe initialization.** The PostHog module loads lazily inside a
  caught initializer; a telemetry failure can never prevent startup or
  compound the failure being reported. The developer diagnostic reports
  success only after the remote gate is open and capture plus flush complete.
- **JS-only dependency.** posthog-react-native has no required native module,
  so adding it does not alter native Android dependencies.
- **Uncaught errors take one path.** SDK autocapture is replaced by a global
  handler wrapper that forwards exceptions through the same sanitizer; the
  root error boundary reports through it as well. Delivery on a fatal crash is
  best-effort.
- **Scope is intentionally narrow.** This pipeline covers the root React error
  boundary and uncaught JavaScript exceptions only. It does not claim Android
  ANR, native-crash, or unhandled-promise-rejection coverage; those require a
  separately reviewed native observability design and Play release.

## Known limitations

- SQLCipher file-level encryption, process-reopen behavior, and database backup exclusion are proven
  on iOS Simulator. Android runtime proof remains.
- iOS background execution is system scheduled and unavailable in Simulator; a physical-device test is required.
- A fully compromised device can observe data while the user has unlocked and opened the app.
- The Expo application is a native Android/iOS target. Its optional web export is unsupported while
  Expo SQLite's web WASM asset is absent in the pinned pnpm package; the existing `apps/web` site remains
  the supported responsive-web surface.
