# packages/shared

## Overview

The domain package every app imports: runtime zod schemas, money and aggregate rules, import parsing, and the mobile sync wire contract. It is platform free by design so the Worker, the browser app, and the native client all run the same rules.

## Stack

- **Language / Runtime**: TypeScript, ESM, no Node built ins
- **Validation**: zod, strict schemas
- **Build**: declarations only through `tsconfig.build.json`; consumers bundle the source
- **Tests**: Vitest from the repo root, in `packages/shared/tests/`

## Key files

| File                           | Owns                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                 | The barrel; every public module except `workbook`                                                          |
| `src/schemas/<domain>.ts`      | Request and response schemas, one file per API surface; `schemas/common.ts` holds the primitives           |
| `src/limits.ts`                | Money caps shared by the REST schemas and the sync contract                                                |
| `src/types.ts`                 | `as const` enums that the schemas consume, plus record and summary interfaces                              |
| `src/money.ts`                 | Amount parsing (`parseAmountToMinor`) and the only sanctioned sign flip                                    |
| `src/sync.ts`                  | Mobile sync protocol constants, cursors, and payload contracts                                             |
| `src/calculations.ts`          | Dashboard summary and cashflow trend math                                                                  |
| `src/planning.ts`              | Debt payoff, savings goal, recurring charge, and anomaly calculators                                       |
| `src/cashflowForecast.ts`      | Forward cashflow projection                                                                                |
| `src/safeToSpend.ts`           | Weekly safe-to-spend amount                                                                                |
| `src/budgetRule.ts`            | The 50/30/20 split (`allocateBudget`), shared by the site calculator and the web Budgets page              |
| `src/preferences.ts`           | Onboarding money preferences (pay cadence, budgeting style, spending focus), their suggestions and prompts |
| `src/overspendingAlert.ts`     | The overspending alert (spent-out week or forecast deficit) and its wording for web and mobile             |
| `src/pet.ts`                   | Pet companion points, daily caps, stages, Free growth cap, egg streak, health, and heal cost               |
| `src/petMoment.ts`             | When the pet pop-up opens (ready egg, growth, sickness, death, or the day's first open)                    |
| `src/petCopy.ts`               | Pet wording both clients render                                                                            |
| `src/petReaction.ts`           | How a hatched pet answers a tap: the combo dance, the floating glyphs, and its voice cue                   |
| `src/petArt/`                  | The egg SVG art, its streak and tap cracks, the hatch shine, the pet's mood, and pet color tints           |
| `src/subscriptions.ts`         | Subscription billing dates, monthly cost, and Subscription ROI (cost per use, idle, week streak)           |
| `src/interest.ts`              | Automatic interest credit dates and amounts in Asia/Manila time                                            |
| `src/transactions.ts`          | Default account choice, balance adjustment, and `formatMinorAmount` for input fields                       |
| `src/remittance.ts`            | Remittance provider comparison and dual currency balances                                                  |
| `src/csv.ts`                   | CSV parsing limits and header normalization                                                                |
| `src/importDate.ts`            | Import date canonicalization                                                                               |
| `src/importPresets.ts`         | Bank import presets and preset detection                                                                   |
| `src/importSubscriptions.ts`   | Subscription candidates detected in an import                                                              |
| `src/fingerprint.ts`           | Import duplicate fingerprints (needs `crypto.subtle`)                                                      |
| `src/categoryMatcher.ts`       | Category matching for imports, receipts, and voice entry                                                   |
| `src/smsNotificationParser.ts` | Bank SMS text parsing for clipboard paste entry                                                            |
| `src/receipts.ts`              | Receipt line item descriptions                                                                             |
| `src/redaction.ts`             | Sensitive text detection and bug report redaction                                                          |
| `src/sharedBudget.ts`          | Unsigned share token encoding and masking                                                                  |
| `src/voiceLanguages.ts`        | The single voice language catalog both clients render                                                      |
| `src/voiceCaption.ts`          | Caption tokenizer shared by the web and native renderers                                                   |
| `src/cancellationGuides.ts`    | Subscription cancellation guide catalog                                                                    |
| `src/financeGuides.ts`         | Public guide page content for the web                                                                      |
| `src/workbook.ts`              | XLS/XLSX conversion, deliberately outside the barrel                                                       |

## Commands

```bash
pnpm --filter @zoption/shared typecheck
pnpm --filter @zoption/shared build      # declarations only
pnpm --filter @zoption/shared test       # the root Vitest `shared` project
pnpm verify:shared                       # this package, then every workspace typecheck
```

## Conventions

- Tests live only in `packages/shared/tests/`, never beside the source, and import a module by relative path (`../src/money`) rather than through the barrel.
- A new schema goes in the `schemas/<domain>.ts` file for its API surface, and `schemas/index.ts` re-exports every domain file. Put a primitive two domains share in `schemas/common.ts` rather than importing across domains.
- Every exported schema is `.strict()`; an unknown key is a rejection, not a warning.
- Add a new enum value to the `as const` array in `src/types.ts` and let `z.enum` follow. Do not widen the schema by hand.
- Keep domain functions pure and platform free: no Node built ins, no DOM, and UTC date math only.
- Decimal text enters the system only through `parseAmountToMinor`; everything else carries integer minor units. Never `parseFloat` at a boundary.
- Domain failures throw named errors (`MoneyParseError`, `CsvParseError`, `WorkbookImportError`); token validation returns result objects instead.

## Gotchas

- `MOBILE_SYNC_PROTOCOL_VERSION` is a literal in every sync message. Changing it breaks both shipped clients at once.
- Cursors are opaque. Pull cursors are `v1.<base36>` and snapshot cursors are `s1.<base36>`; only the server mints them, and a client that parses or builds one is a bug.
- A transfer is never a change log entity, only a snapshot used in conflict payloads.
- Deletes are tombstones with a null payload, and an upsert payload id must equal the entity id. The budget `entity_exists` conflict is the one deliberate exception.
- Category `iconEmoji` defaults to null so older change log rows do not force a resync. Do not make it required.
- Per entity money caps live once in `limits.ts`; the REST schemas and `sync.ts` import them, and `tests/limits.test.ts` pins both sides. A new debt must have a positive balance, while an update or synced snapshot may reach zero.
- `TRANSACTION_MAX_MINOR` caps the REST transaction schemas only. The sync push contract builds the same schemas uncapped (`mobileSyncTransactionPayloadSchemas`) so the Worker refuses an over-cap entry per operation, and snapshot schemas stay uncapped so older rows still pull.
- A monthly budget row with a limit of zero means that category is not budgeted. Budget rows are upsert only, so clearing a limit leaves the row behind; filter `limitMinor > 0` before counting plan totals, remaining budget, or utilization (`docs/maintainability.md`).
- Share tokens are unsigned and therefore public. Mask sensitive fields before encoding.
- `financeGuides.ts` is in the barrel, so Metro (which does not tree shake) ships the guide content to mobile. Moving it to a subpath export means editing the guide page imports, and `apps/site/tests/content-freshness.test.ts` dates those pages from the last commit that modified a source, so that change forces guide date bumps. Do not move the file itself either; `apps/site/src/seo/contentSources.ts` lists it by path.
- `workbook.ts` must stay out of the barrel: it lazily imports the SheetJS build from a CDN tarball and applies its own zip bomb limits.
- `money.ts` is also exported as `@zoption/shared/money` so browser islands can parse amounts without bundling the barrel (and zod). Keep it import free. `budgetRule.ts` is exported the same way as `@zoption/shared/budget-rule` for the site's 50/30/20 island, and must stay import free too.
- `fingerprint.ts` needs `crypto.subtle` and `TextEncoder`; treat that as a platform requirement for any new consumer.

## Related specs

- `docs/maintainability.md`, `docs/mobile/shared-compatibility.md`, `docs/mobile/sync-protocol.md`
