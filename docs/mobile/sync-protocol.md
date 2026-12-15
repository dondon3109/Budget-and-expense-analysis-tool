# Mobile synchronization protocol

Status: Milestone 4 implementation in progress. The isolated branch implements versioned contracts,
D1 revision/change foundations, authenticated pull, and atomic encrypted mobile pull application for
accounts, categories, transactions, and tombstones. The end-to-end push slice supports account and
category create/update/archive, non-transfer transaction create/update/delete, and atomic transfer
create/update/delete, including local
composition, restart replay, acknowledgement, retry, conflict preservation, and atomic creation of
new references with their dependent transaction. The current production API and D1 have not changed.

## Goals and invariants

- Preserve tenant isolation and Worker-side authority.
- Accept durable offline changes without device-clock conflict rules.
- Make retrying the same operation safe.
- Converge web and multiple mobile devices without silent data loss.
- Apply each transfer and import commit atomically.
- Keep deleted rows discoverable until every active client can advance past their tombstones.

## Server data model additions

Each syncable row gains a server-owned integer `revision`, `created_at`, `updated_at`, and nullable deletion metadata. D1 maintains a tenant-scoped monotonic change sequence; every committed row change appends one change-log entry with `sequence`, entity type, entity ID, row revision, operation, and server timestamp.

The sequence is monotonic within a tenant, not global. Clients treat it as an opaque cursor and never compare device timestamps.

The Worker maintains tenant-scoped idempotency records keyed by `(tenant_id, client_id, idempotency_key)`, including a canonical request hash and the prior result. Reuse with a different payload is rejected.

The local implementation names these tables `mobile_sync_state`, `mobile_sync_changes`, and
`mobile_sync_idempotency`. D1 triggers add existing web/API account, category, and transaction writes
to the same change stream. Migration bootstrap changes are ordered by entity type and ID within each
tenant so an existing workspace can start from cursor zero. Migration
`0036_mobile_sync_atomic_transfers.sql` adds immutable transfer-group membership and maps the two
change sequences produced by each transfer revision into one atomic pull group. Existing valid
linked pairs are bootstrapped into both structures.

## Client identifiers

- `client_id`: random installation/workspace UUID stored with the encrypted local workspace, not used for authorization.
- Entity IDs: UUIDv4 generated before the local write.
- `operation_id`: UUIDv4 primary key for one outbox entry.
- `idempotency_key`: stable UUID for the logical server mutation; unchanged across retries.
- `base_revision`: last acknowledged server revision the mutation was composed against, or `0` for create.

The Worker derives the tenant from the verified Supabase subject. A tenant ID in a request body is rejected by strict schemas.

## Local transaction

An approved offline mutation uses one SQLCipher transaction:

1. Validate the command and referenced local rows.
2. Write the optimistic entity projection with `sync_state = pending`.
3. Write the encrypted outbox operation and explicit dependencies.
4. Commit.
5. Notify observers only after commit succeeds.

A process kill before commit changes nothing; a kill after commit leaves enough state to resume.

The implemented transaction repository shares one serialized writer with pull application. One active
outbox row is allowed per entity. A pending, never-attempted operation may be coalesced; once marked
`sending` or attempted, its payload and idempotency key are immutable. A process restart therefore
replays the exact saved request instead of mutating a key underneath an uncertain server result.
New account and category creates may be selected immediately for a new transaction. The transaction
outbox row records the exact parent operation IDs, and a parent cannot be cancelled while that child
exists. The batch selector treats the connected component as one unit: it neither splits the graph nor
mixes it with unrelated operations.

A transfer is represented locally by two transaction rows and exactly one `transfer` outbox entity.
Create, full-command edit, delete, acknowledgement, failure, and conflict-state changes always touch
both rows in the same SQLCipher transaction. Transfer commands initially require synchronized active
accounts and a synchronized available transfer category; they do not join new-reference dependency
graphs in protocol version 1.

A payment can name the debt it pays (`debtId`): an expense, or a transfer into a credit card or
payable account, where the link sits on the sending leg. The debt must already be synchronized, since
a transaction cannot depend on a debt create. The server owns debt balances: it pays the debt down on
push, gives the amount back on edit or delete, and the new balance reaches the device as a debt
change. Until then the device shows each debt's stored balance minus the payments still queued
after the debt's own pending edit (`apps/mobile/src/db/pending-debt-payments.ts`), and a debt edit
stores what the person typed plus those payments, so the server ends at the typed balance once
they apply. An edit without `debtId` keeps the stored link.

A transaction or transfer create may also say how it was entered (`entryMethod`, one of
`transactionEntryMethods` in `packages/shared/src/types.ts`). It is push-only: the Worker stores it in
`transactions.entry_method` for first-party feature counts and never puts it in a pull payload, so it
needs no client feature. The client keeps it when an edit rewrites a create that has not synced yet.
Older releases send none, and their rows store `NULL`.

## Client features

Installed apps validate responses strictly and reject unknown keys or enum values, so a payload
addition goes only to clients that name it in the `x-zoption-sync-features` header (comma separated,
unknown names ignored; the list is `mobileSyncFeatures` in `packages/shared/src/sync.ts`). Without it
the Worker sends version 1 payloads as first shipped. Shaping happens at read time in
`apps/api/src/db/mobile-sync/features.ts`, so the change log and its triggers stay unchanged.

| Feature             | Adds                                                                                         | Without it                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `debt-links`        | `debtId` on transaction and transfer payloads, read from the row                             | No `debtId` key                                                               |
| `account-types-v2`  | Account types `virtual`, `investment`, `receivable`, `payable`                               | Those accounts arrive as `other`                                              |
| `account-types-v3`  | Account type `ewallet`                                                                       | Those accounts arrive as `other`                                              |
| `budget-scopes`     | `occasionId` on budget payloads: a budget row for a calendar event                           | No `occasionId` key; occasion rows arrive as tombstones                       |
| `family-workspaces` | `authorUserId` on transaction and transfer payloads, read from the row, and syncing a family | No `authorUserId` key; a family request answers `400 workspace_not_supported` |

## Family workspaces

A client syncs a family by sending `X-Zoption-Workspace` with the family id on every sync request,
and it keeps that family in its own local database. The family's change log, cursors, and
snapshots are the family tenant's own. Pull, snapshot, and acknowledge are reads, so viewers and a
closing family can use them; a viewer's push answers `403 workspace_read_only`, a closing family's
`403 workspace_closing`, and someone no longer in the family `403 workspace_forbidden`.

A push into a family runs the rules of its REST routes (`apps/api/src/db/mobile-sync/family.ts`):
a new transaction or transfer records the pusher as its author; a member's update or delete of an
entry someone else added is rejected with `invalid_operation`; goals, debts, subscriptions, and
events are rejected with `unsupported_operation`, and any of these fails a whole dependency graph.
Edits and deletes go into the family journal, so history and Undo work as on the web, and a new
expense runs the family alerts when it syncs. A result stored before the rules changed replays
unchanged.

On the phone each family is its own encrypted file, keyed by the person plus the family
(`familySubject`, `apps/mobile/src/features/family/workspace-record.ts`), with the schema every
workspace file shares. Only the shown workspace pulls; after it syncs, the phone pushes (never
pulls) the outboxes of its other workspaces through a second connection, once per launch, switch,
and background run. A family opens offline only after one sync has finished on that phone. When a
family refuses this phone, the app lists the changes it is dropping, then deletes the family's file
(`workspace_forbidden`, falling back to personal) or rebuilds it from a snapshot (viewer, closing).

Remittances (`remittance`) sync only in a family. A create records a send by the pusher, and with
`received` also its arrival; an update confirms the arrival; a delete cancels a send that has not
arrived, by its sender or the owner. Confirming creates the income transaction under the
`transactionId` the client chose, so the phone's own row and the server's match the way a
transfer's legs do, and the family is notified as on the web. The payload carries the send and
`transactionId`; the received amount, account, and date are that transaction's.

On the phone the arrival is a local income row that never has an outbox row of its own: it uploads
inside the remittance, and acknowledging the remittance marks it synced so the next pull can apply
the server's copy over it. A refused or conflicting remittance change offers only "use the
family's version", which restores the server copy (or the last synced state) and drops a local
arrival that never uploaded (`apps/mobile/src/db/transaction-mutations/commands/remittances.ts`).

## Released app contracts

`packages/shared/contracts/mobile-sync/<versionName>.json` records, for every app release still
supported, the features it sends, JSON Schemas of the strict responses it accepts, and one push
request it sends. `apps/api/tests/mobile-sync-released-contracts.test.ts` replays the current sync
engine against each contract (snapshot, pull, push, and acknowledge over fixtures that reach every
feature-gated field), so a server change that would break an installed app fails CI. Freeze the
contract when bumping the mobile version, from the commit the Play bundle is built from:

```bash
node scripts/freeze-mobile-sync-contract.mjs 0.2.46-beta
```

The test requires a contract for the version in `apps/mobile/package.json`, and that the oldest
contract matches `MOBILE_SYNC_MINIMUM_APP_VERSION` in both Worker environments. The app sends its
version in `x-zoption-app-version` on every sync request; a release below the floor gets
`426 app_update_required`, shows "update the app to keep syncing", keeps its outbox, and stops
scheduling retries. Releases before 0.2.46 send no version and are let through. Retiring a release
means deleting its contract and raising the floor in `apps/api/wrangler.deploy.jsonc` in the same
change. 0.2.43 and 0.2.44 are not supported: they reject the `systemKey` on
category payloads and currencies other than PHP and USD, both of which production sends to every
client.

## Push

`POST /api/app/sync/push` accepts a bounded ordered batch. Operations include entity, command, entity UUID, base revision, idempotency key, dependencies, and a strictly validated command payload. The Worker:

1. Authenticates and derives the tenant.
2. Resolves prior idempotent results.
3. Validates dependency order, plan, ownership, references, monetary invariants, and rate limits.
4. Compares `base_revision` with the current row revision.
5. Applies safe operations in a D1 transaction and assigns revisions/change sequences/server timestamps.
6. Returns one result per operation: acknowledged, conflict, retryable rejection, or permanent rejection.

Transaction, transfer, and remittance arrival amounts above `TRANSACTION_MAX_MINOR`
(`packages/shared/src/limits.ts`) are refused as that one operation (`invalid_operation`, "The amount
is too large."), not as a `400` for the batch. The push contract therefore keeps those amounts
uncapped (`mobileSyncTransactionPayloadSchemas`) while the REST schemas cap them, and the pull
snapshots stay uncapped so rows stored before the cap still sync.

The first implementation should use atomic batches for one dependency graph. It must not acknowledge a dependent child if its parent failed. A transfer is one command whose two legs and change-log entries commit in one D1 transaction.

The implemented server slice accepts dependency-free account, category, and non-transfer transaction
operations. Client-generated UUID creation, exact-base-revision updates/deletes, the D1 mutation,
trigger-generated change row, and tenant/client/idempotency acknowledgement commit in one D1 batch.
Retrying the same key and canonical operation returns its stored result; using that key for different
content is a conflict. Concurrent loss of the expected revision returns the current validated server
snapshot instead of overwriting it.

Account and category `delete` commands preserve the existing product behavior: they archive the row
and emit a revisioned upsert rather than hard-delete user-visible metadata. Permanent system rows,
case-insensitive name uniqueness, category restore rules, and the current Free/Pro custom-category
allowance remain server-authoritative.

The Worker also accepts one connected create graph containing new account/category roots and dependent
non-transfer transactions. Dependencies must reference earlier operations and exactly match the new
references used by each transaction. All names, entitlements, existing references, category kinds,
and projected Free-plan limits are preflighted. Success executes every mutation and idempotency
acknowledgement in one guarded D1 batch; any zero-row conditional mutation aborts and rolls back the
whole graph. A preflight rejection persists one deterministic result set: the failing operation keeps
its specific code and every otherwise-valid operation receives `dependency_failed`. Replaying the
whole graph returns the stored results, while a partial replay or reused key fails closed.

Atomic transfer commands use the transfer-group UUID as their logical entity ID and client-generated
UUIDs for both ledger rows. The Worker validates both accounts, the transfer category, fee invariants,
plan access, ownership, idempotency, and the common base revision before executing the group claim,
both legs, and acknowledgement in one guarded D1 batch. Updates and deletes condition the second leg
on the first leg's success; any missing or stale leg makes the final acknowledgement fail and D1 rolls
back the whole batch. Conflicts return one validated logical transfer snapshot instead of selecting a
leg as authoritative.

The mobile coordinator drains up to 100 bounded operation batches before pull, refreshes an expired
session once, and applies each response on the keyed database connection. Acknowledgements remove the
outbox row only while updating the local server revision in the same transaction. Network and timeout
failures persist exponential full-jitter retry metadata; permanent rejections remain failed and
visible. A conflict writes the acknowledged base, local command, and current server snapshot before
marking the entity conflicted. The foreground coordinator schedules the earliest persisted retry and
cannot report `synced` while any outbox operation remains outstanding.

## Pull

`POST /api/app/sync/pull` accepts the last opaque tenant cursor and a bounded limit. The Worker returns an ordered change batch, row payloads or tombstones, and `next_cursor`. The next cursor advances only after the mobile client applies the entire batch in one local transaction.

An unknown/expired cursor returns a typed `full_resync_required` response. Full resync builds a new encrypted generation beside the current database, verifies it, then atomically switches generations; it never clears the only readable local copy first.

Protocol version 1 encodes the tenant-local integer sequence as a canonical opaque `v1.<base36>`
cursor. Pull is bounded to 200 changes and reads one extra row to report `hasMore` without claiming
completion. The Worker now rejects cursors below its retained floor. After the final page commits, the
mobile client acknowledges the exact encrypted-workspace client UUID and committed cursor; cursor
regression and acknowledgements outside the retained window fail closed.

The Worker also exposes a client-bound, one-day resumable full snapshot at a fixed server sequence.
Snapshot pages contain each entity's latest live version in dependency order, preserve atomic transfer
pairs, and return the incremental cursor from which normal pull resumes. Daily compaction expires
inactive clients after the documented 90-day offline window and removes only old changes that every
active client acknowledged; it pauses while a snapshot session is active and retains each latest live
row. The mobile client now streams those pages into a new encrypted generation built beside the current
database, applies each validated change on the keyed SQLCipher connection, records the resumed incremental
cursor, verifies referential and transfer-pair integrity plus subject/client identity, then atomically
switches the generation pointer and removes only the superseded copy. A failed or partial build is deleted
and never clears the readable local database first. The Worker keeps a keyset checkpoint per page in
`mobile_sync_clients.snapshot_checkpoint_json`, so each later page of the session seeks to where the
previous one stopped instead of rescanning earlier pages.

A first sync, where the workspace has no cursor, no outbox rows, and no synchronized rows, streams the
snapshot straight into the live database instead: each page commits on its own and the resumed cursor is
recorded only after the last page. Because a snapshot carries no deletes, a workspace left with rows but no
cursor by an interrupted first sync never takes that path again; it pulls incrementally from the start,
which replays every delete since.

Each transfer revision assigns the same atomic-group token to its two adjacent change rows. Pull never
cuts that pair: a limit of one still returns both legs when the pair is first, while a pair that would
overflow a non-empty page starts the next page. A cursor inside a pair or malformed group fails closed
with `full_resync_required`. The shared response remains bounded to 200 changes.

A bill's changes all carry the group token `subscription:<id>`, which has no revision, so every edit,
payment, and delete of that bill or its charge shares it. Pull keeps a bill change and the charge
change right after it on one page, and treats every other change in that group as an ordinary
single change: a lone bill edit or delete, or a cursor between two of one bill's changes, is valid and
never asks for a full resync.

On the phone, a full resync after the app is open reopens the rebuilt file in place: the shown screens
stay mounted on the previous workspace until the new one opens, so the user never drops back to the
full-screen loader or to Home.

The mobile transport uses the fixed pull path, caps decoded response size, and validates the shared
schema before persistence. Each pull page and its cursor commit on the keyed SQLCipher connection in one
transaction. A process interruption therefore leaves either the prior page/cursor or the complete new
page/cursor. Tombstones remain even when the deleted row was never present locally. Server revisions
older than the local durable revision are ignored; any server change overlapping a pending, failed, or
conflicted local row stops with `local_conflict` and does not advance the cursor.

Foreground pulls are bounded by page count and per-request timeout. An expired token is refreshed
once. Pull, snapshot, and acknowledge draw from their own tenant budget of 300 requests a minute
(`tenant-sync-read`), apart from the 60 a minute that push and every other write share, because a
first sync on a new phone reads page after page. A `429` inside a run waits its `Retry-After` (at most
a minute, three times per request) and repeats the request; past that the run reports the limit and
schedules its own retry, resuming from the durable cursor. NetInfo can delay an attempt but only the Worker response and local commit produce `synced`.
Startup opens an already-synced immutable-subject-scoped local workspace without waiting for Worker
availability; the independent Worker identity assertion gates synchronization, not offline reads. A
fresh local workspace that has never completed its first sync stays behind the full-screen loading
screen until that initial sync acknowledges its cursor, so signing into an existing account on a new
install never flashes empty setup or tutorial steps before its records arrive.

## Conflict policy

- Create with a previously unseen UUID succeeds if references and plan allow it.
- Identical idempotency retry returns the stored result.
- Update/delete with the current base revision succeeds.
- Update/delete with a stale base revision is a conflict unless a field-level merge is proven safe.
- Financial amount, kind, date, accounts, category, transfer fee, or deletion conflicts are never last-write-wins.
- A conflict record stores the local proposed command, the acknowledged base snapshot, and the current server snapshot. The visible entity stays explicitly conflicted until the user chooses a resolution.
- Resolution is a new operation based on the current server revision. “Keep mine” is never an unversioned overwrite.

The implemented transaction, transfer, account, and category reviews present the preserved device and server
versions. `keep_server` applies the validated server snapshot and closes the conflicted outbox row
atomically. `keep_local` closes the old operation, creates a fresh idempotency key, and queues a full
update using the preserved server revision as its base. If the server changed again first, that new
operation conflicts again instead of overwriting it. Account/category metadata has no automatic
field-level merge in this first vertical slice.

## Deletions

Deletes create server tombstones with a new revision and sequence. Clients retain local tombstones until the server cursor proves the delete is acknowledged. The server retains changes for the 90-day supported offline window and compacts acknowledged tombstones only after every active client advances beyond them; a later full snapshot represents the deleted row by its absence.

## Retry classification

| Result                                            | Client behavior                                                                                             |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Network failure, timeout, `429`, `5xx`            | Retry with bounded exponential backoff and full jitter; retain operation                                    |
| `401` expired token                               | Pause batch, refresh once, then retry; require sign-in if refresh fails                                     |
| `403` plan limit                                  | Permanent rejection with upgrade/edit/discard action; do not retry unchanged                                |
| Invalid/archived category or account              | Permanent blocked operation; let user repair reference                                                      |
| `409` stale revision or duplicate semantic import | Materialize conflict/duplicate state; no blind retry                                                        |
| `410 account_deleted`                             | Freeze workspace, prevent new writes, enter deletion recovery/cleanup flow                                  |
| Schema/invariant failure                          | Permanent rejection; preserve command for user-visible repair/support diagnostics without sensitive logging |

Backoff is persisted per outbox row. Foreground sync may run immediately; background sync is opportunistic and interruptible.

## Web/mobile convergence

Existing web CRUD writes must also increment row revisions and append the same tenant change log inside their D1 transactions before mobile sync can be released. The web client does not need an outbox initially, but its server mutations participate in the same concurrency model.

## Imports

File parsing and preview remain non-mutating. Confirmed commit is an online atomic server operation. A commit token and tenant-scoped idempotency key prevent retry duplication; transaction fingerprints remain the semantic duplicate constraint. Imported rows enter the change log in the same atomic commit.

## Verification scenarios

- Kill after local entity write attempt but before transaction commit.
- Kill after local commit and before first push.
- Lose the response after server commit, then retry the same idempotency key.
- Edit the same transaction on web and two mobile devices from the same base revision.
- Delete a category while an offline transaction references it.
- Exceed a Free limit while offline, then reconnect.
- Interrupt a multi-page pull before local cursor commit.
- Transfer push failure at every statement boundary.
- Duplicate import commit after response loss.
- Sign out or switch subjects with pending/conflicted operations.
