# Agent guidance

Zoption is a budget and expense tracker: a public Astro site at `zoption.site`, a React web app at `app.zoption.site`, an Expo Android/iOS app, and a Cloudflare Worker API that owns all financial data.

## Working style

- A question is a read-only request. Answer it, then offer to implement.
- Be cautious with destructive actions. Look before deleting or overwriting.
- "Mobile" means the Expo Android/iOS app unless Don explicitly says web on mobile. Make mobile changes in `apps/mobile`.
- Run `pnpm verify` before reporting done and report its result. A green scoped typecheck or test file does not prove the tree is green.
- Start long reports with a TL;DR. Skip it for short answers and small changes.

## Invariants

Never trade these for shorter code (details in `docs/maintainability.md`):

- Money is integer minor units (centavos) end to end. Parse only with the shared `parseAmountToMinor`; never float math.
- Every tenant data read and write is scoped by `tenantId` from the auth context, never from request input.
- Auth fails closed. Validate at I/O boundaries (HTTP bodies, env, storage, third-party APIs, user input) with `@zoption/shared` zod schemas, then trust the types internally.
- Mobile writes a mutation and its outbox row in one SQLite transaction.

## Implementation

- Write the smallest change that preserves behavior and contracts. Prefer fewer files, types, hooks, and wrappers; extract only reused or independently testable logic.
- When replacing logic, delete the old path instead of wrapping it. Keep error or compatibility handling you have not proven dead.
- In UI code, derive values during render. No `useState` plus sync `useEffect` to mirror props or query data.
- Prefer early returns and plain domain branches over clever maps or dense ternaries.
- Comments explain constraints and non-obvious why. Keep existing ones current.
- Match the local file's style.
- User-facing copy (app, site, emails, legal pages, store listings) never names the assistant's AI provider or model. Say "AI assistant" or "third-party AI provider": the provider and model are admin configuration at `/app/admin/provider-configs` and change without a copy edit.
- Design: no gradients on cards, floating cards, or backgrounds. Colors come from the theme tokens (web `packages/web-common/src/styles/tokens.css`, mobile `apps/mobile/src/ui/tokens.ts`).

## Documentation

- Update the doc that owns a fact (command, config value, binding, external setting) in the same change that moves it.
- `docs/deployment.md` records what is actually configured in the Supabase, Cloudflare, PayPal, Dodo Payments, and Resend dashboards and how to read it back. No setting should need a dashboard login to learn.
- Record facts that stay true, not narration of what a commit did.

## Commits and releases

- Conventional Commits, imperative subject, optional scope: `feat` (minor), `fix` (patch), `feat!` or a `BREAKING CHANGE:` footer (major). Use `docs`, `test`, `chore`, `refactor`, `style`, `ci`, `build` for non-releasing work; never label maintenance as `feat`/`fix` to force a release.
- Never edit the web/product version by hand. semantic-release tags `main` after CI.
- Never deploy production manually. Merging an ordinary change does not release. Merging a release-prep commit (an `android.versionCode` bump) dispatches the `Production Release` workflow once its CI passes (`release-dispatch.yml`), which runs D1 migrations, the Worker and Pages deploys, smoke checks, semantic-release, and then the Google Play bundle build; approving its `production` environment gate is the deploy. Manual commands are emergency recovery only and never run alongside it.
- Before a release, update the in-app patch notes so they match what ships: `packages/web-common/src/releases/currentRelease.ts` (the "What's new" list and `releaseHistory`).
- Every release is a new web **and** mobile version. Bump `apps/mobile/package.json` `version` and `android.versionCode` in `apps/mobile/app.config.ts` (`0.2.34-beta` → `20334`), and freeze that version's sync contract (`node scripts/freeze-mobile-sync-contract.mjs <version>`, `docs/mobile/sync-protocol.md`). `Production Release` refuses to start without the bump; upload the Play bundle it builds in Play Console by hand (`docs/mobile/build-instructions.md`). Google Play is the only Android distribution: no sideloaded APK.
- `CHANGELOG.md`: add notable user-facing changes under `Unreleased`. After semantic-release succeeds, move them under the exact released version and date in a follow-up `docs:` commit. Never guess a version or mark a failed release as published.

## Stack

- TypeScript, Node 22+, pnpm 11 workspaces (`apps/*`, `packages/*`).
- Web: React 19 + Vite, TanStack Query. API: Hono on Cloudflare Workers, D1, Supabase Auth. Mobile: Expo + expo-router, encrypted SQLite. Shared: `@zoption/shared` zod schemas and domain rules.

## Where things live

Start from the first file listed, then read the package guide for that area. Every path is repo-relative.

| Task                             | Start here                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API endpoint                     | `apps/api/src/routes/<surface>.ts` (`createXRoutes`), wired and mounted in `apps/api/src/app.ts`                                                                                             |
| Tenant data and SQL              | `apps/api/src/db/<entity>.ts`; a schema change is a new hand-written root `db/migrations/NNNN_*.sql` plus root `db/schema.ts`                                                                |
| Request, response, or enum shape | `packages/shared/src/schemas/<domain>.ts` and the `as const` enums in `packages/shared/src/types.ts`                                                                                         |
| Money parsing, caps, and display | `packages/shared/src/money.ts`, caps in `limits.ts`; web `apps/web/src/lib/formatters.ts`; mobile `apps/mobile/src/ui/components/MoneyValue.tsx`                                             |
| Dashboard, budget, and plan math | `packages/shared/src/calculations.ts`, `planning.ts`, `cashflowForecast.ts`, `safeToSpend.ts`                                                                                                |
| Mobile sync                      | Contract `packages/shared/src/sync.ts`; server facade `apps/api/src/db/mobile-sync.ts`, push handlers in `db/mobile-sync/push/`; client `apps/mobile/src/sync/`, `src/db/sync-repository.ts` |
| Web private page                 | `apps/web/src/pages/<Name>Page.tsx`, route in `apps/web/src/App.tsx`                                                                                                                         |
| Public page, SEO, or `llms.txt`  | `apps/site/src/seo/siteMetadata.ts` and a route file in `apps/site/src/pages/`                                                                                                               |
| Web server call and cache key    | Call in `apps/web/src/lib/api/<domain>.ts`; hook and invalidation in `apps/web/src/queries/<domain>.ts`; keys in `apps/web/src/lib/queryKeys.ts`                                             |
| Mobile screen                    | `apps/mobile/src/features/<area>/<Name>Screen.tsx`, exposed by a one-line route in `apps/mobile/app/`                                                                                        |
| Mobile local read                | Hooks in `apps/mobile/src/db/local-workspace-state.tsx`, queries in `apps/mobile/src/db/repository.ts`, shapes in `src/db/view-models.ts`                                                    |
| Mobile local write               | Facade `apps/mobile/src/db/transaction-mutation-repository.ts` over `src/db/transaction-mutations/commands/<entity>.ts`; local schema in `src/db/migrations.ts`                              |
| Mobile network call              | `apps/mobile/src/api/<area>.ts` through `apiRequest`                                                                                                                                         |
| AI assistant and voice           | `apps/api/src/assistant/`, `docs/assistant.md`, `docs/voice-live.md`                                                                                                                         |
| Billing                          | `apps/api/src/billing/`, `apps/api/src/db/billing.ts`, `apps/api/src/routes/{billing,paypal-webhooks,dodo-webhooks}.ts`                                                                      |
| Adding an entity end to end      | The checklists in `docs/maintainability.md`                                                                                                                                                  |
| Release notes and versions       | `packages/web-common/src/releases/currentRelease.ts`, `CHANGELOG.md`, `apps/mobile/package.json`, `apps/mobile/app.config.ts`                                                                |
| CI, release, and rollback        | `.github/workflows/`, `.github/actions/setup/`, rulesets in `docs/deployment.md`                                                                                                             |
| Promo video                      | `promo/README.md`; the cut and every timing live in `promo/src/timing.ts`                                                                                                                    |
| Deployed dashboards and secrets  | `docs/deployment.md`                                                                                                                                                                         |

`docs/archive/` holds point-in-time reviews, audits, and plans. Read them for history, never as current fact.

## Commands

```bash
pnpm install         # install workspace dependencies
pnpm verify          # workspace links, structure check, typecheck, lint, format check, Vitest, mobile Jest; run before reporting done
pnpm verify:changed  # inner loop: only the scoped checks the current diff needs (--dry-run prints the plan)
pnpm verify:api      # also verify:web, verify:site, verify:mobile, verify:shared, verify:scripts
pnpm dev             # api, web, and mobile together
pnpm test            # Vitest projects: api, web, shared, web-common, site, scripts
pnpm vitest run --project api tests/goal-profile   # one project, filtered by path
pnpm test:mobile     # colocated mobile Jest suites; pass a path to filter
pnpm test:e2e        # Playwright; applies local D1 migrations first
pnpm format          # prettier --write
```

Pick the narrowest verify while iterating: `pnpm verify:changed` works it out from the diff. Finish with `pnpm verify`.

Always run Vitest from the repo root (or through a package `test` script, which points at the root config). `node scripts/check-structure.mjs` enforces a 1000 line limit per file and one-line mobile route files; split a file rather than raising its ceiling. [`scripts/README.md`](scripts/README.md) lists every script.

## Package guides

Read the one for the area you touch:

- [apps/api/AGENTS.md](apps/api/AGENTS.md): Worker API, D1 migrations, tenancy, sync protocol
- [apps/web/AGENTS.md](apps/web/AGENTS.md): signed-in browser app, auth flows, CSP
- [apps/site/AGENTS.md](apps/site/AGENTS.md): public Astro site, SEO manifest, headers and CSP, analytics proxy
- [apps/mobile/AGENTS.md](apps/mobile/AGENTS.md): Expo client, local workspace, outbox, Android releases
- [packages/shared/AGENTS.md](packages/shared/AGENTS.md): shared schemas, money rules, sync contracts
- [packages/web-common/AGENTS.md](packages/web-common/AGENTS.md): theme tokens, fonts, consent, and release data shared by web surfaces
