# AI Financial Assistant

Zoption's AI Financial Assistant is a budgeting and financial-wellness interface over the authenticated user's financial workspace. It reads records through fixed tools and never writes on its own: the writes it can lead to are a transaction it drafted, saved only when the user taps Save (see Logging transactions), and a subscription, goal, debt, account, category, budget, or transaction change it proposed, applied only when the user taps Confirm (see Changing subscriptions, goals, debts, and accounts). The configured AI provider (DeepSeek by default; OpenAI, Anthropic, Gemini, Meta, or Muse Spark when activated) interprets questions and explains verified results; Zoption's Worker owns tenant scope, compliance classification, date resolution, financial calculations, data-quality checks, and final-answer validation.

## Data flow

1. The browser sends one user message and an idempotency UUID to `/api/app/assistant/*` with the normal Supabase bearer token.
2. Existing Worker middleware verifies the JWT and resolves the user's D1 tenant.
3. The Worker loads bounded tenant-owned chat history and creates a trusted turn policy. The policy classifies regulated topics, resolves dates in `Asia/Manila`, and identifies required tool groups.
4. Ambiguous dates and personalized regulated-topic recommendation requests receive deterministic server responses without a provider call or AI-usage charge.
5. Provider-backed turns call the active assistant configuration (DeepSeek `deepseek-flash` by default) with the trusted policy, bounded history, approved tool definitions, and no tenant or user identifier.
6. While required tool groups remain unsatisfied, the Worker requires tool use, and reads a still-missing group itself when the model stops asking or reaches its final call, handing those records back as data. It validates every argument against strict schemas and the server-resolved date range before running tenant-scoped reads or calculations.
7. The Worker validates the final answer against successful tool output. Unsupported money, percentages, dates, counts, internal identifiers, unsafe formats, named-filter substitutions, and disallowed regulated recommendations are rejected. One corrective retry is allowed; otherwise Zoption returns a deterministic safe fallback.
8. D1 stores the user message, final answer, structured response metadata, and a sanitized run/tool audit snapshot. Raw provider payloads, hidden reasoning, credentials, notes, secrets, tenant IDs, and user IDs are not stored in the audit trail.
9. When metadata-only PostHog AI Observability is enabled, each real provider call emits a deferred `$ai_generation` event containing only random trace/span IDs, provider/model, latency, token counts, call sequence, finish/error categories, tool-choice mode, and deployment environment. Questions, answers, history, financial records, tool definitions/names/arguments/results, credentials, and Zoption identifiers are excluded.
10. Threads, messages, runs, and tool snapshots share the thread's 90-day retention lifecycle and are deleted together. PostHog metadata is retained separately under the current 12-month event-retention plan. PostHog controls provider-side retention enforcement and deletion timing, so those events do not disappear when a chat is deleted and may remain through that provider retention period.

The browser cannot submit a tenant ID, model, system prompt, tool definition, assistant message, or tool result.

## Voice mode

The assistant offers two conversation types and nothing in between: text chat and voice
conversation. Both share the same Worker assistant turn (same tools, consent, AI usage pool, and
validation) and the same versioned voice consent, which the user accepts before the browser ever
requests microphone access.

Text chat is mic-in / text-out. The composer keeps its microphone: a push-to-talk recording of at
most 60 seconds transcribes through the live `gemini-3.5-transcribe-live` stream when the admin has
activated it (otherwise the batch `POST /transcriptions` fallback) and fills the composer draft as
live partials, then a final transcript for review before Send. Replies are always text — text chat
never calls Fish Audio `/speech` and never attaches audio to a message, even when an older browser
profile still stores a spoken reply preference. There is no voice picker or spoken-vs-text toggle in
text chat. Browser-side voice-activity detection ends the recording after speech followed by 1.4
seconds of silence, while seven seconds without detected speech ends without sending audio for
transcription.

Voice conversation is the spoken-reply surface. The user starts it on purpose with "Voice chat" next
to "New chat" and lands on a full-screen talk-to-the-ball experience: a central orb with obvious
listening, thinking, and speaking states (static ball plus status text under
reduced motion, from the system or the in-app switch), backed by a live caption layer showing Gemini partials, then the final
user line, then the assistant reply text while Fish Audio plays it. No Send tap is needed: after a
final transcript the client runs the same Worker turn used by text chat, then speaks the completed
reply with the pinned Bright Female voice (`speechVoice "bright"`) — the only voice offered, with no
picker. Completed voice turns are stored as `kind: "voice"` threads (migration `0049`) so history
marks them with a Voice badge instead of mixing them in as text chats. If speech is unavailable, the
assistant text still appears in the caption layer with a notice that spoken replies are unavailable.

The browser holds recordings and generated audio only in memory, and Zoption does not write either
to D1. Speech generation accepts only a completed assistant message owned by the current tenant. The
Fish API key remains a Worker secret, request bodies are bounded before multipart parsing, and
transcription and speech have separate tenant rate limits.

The rollout remains dual-gated in each build and Worker environment. `ASSISTANT_VOICE_ENABLED`
exposes the microphone and enables the authenticated voice routes. Local transcription uses a remote
Workers AI binding; spoken replies additionally require `FISH_AUDIO_API_KEY` in the untracked
`apps/api/.dev.vars` file. Without that key, voice input remains available while spoken replies are
explained as unavailable.

TTS is pinned to Fish Audio's free `s2.1-pro-free` model. The Worker rejects any other configured TTS model. Transcription starts within Cloudflare Workers AI's daily free allocation and should be monitored before enabling paid Workers AI usage.

## Language

The assistant answers in the language the user writes in. `prompt.ts` tells the model to reply
naturally in Filipino or Taglish when the user writes in either, while keeping exact currency
codes (`PHP 1,234.56`) and tool-grounded facts unchanged. Two deterministic paths answer without
a provider call and follow the same rule: a regulated-topic redirect and its disclaimer are
served in Tagalog when the message reads as Tagalog (`compliance-policy.ts`), and an ambiguous
date is clarified in Tagalog too (`date-range.ts`). The date parser checks Tagalog relative
periods before English month names, so "ngayong buwan" means this month and not May.

Voice input carries the same choice. `parseVoiceLanguage` in `packages/shared` folds whatever a
client sends (`auto`, `en`, `fil`, or the older `tl`) into those three values, and the chosen
language reaches the transcription provider: Whisper gets a language-appropriate
`initial_prompt`, Google STT gets explicit `fil-PH` and `en-US` codes per API shape, and Gemini
Live gets `languageCodes` plus a bilingual system instruction. `auto` asks the provider to detect
the spoken language instead of defaulting to English.

On web, Auto leaves transcription to the server. The browser's own `SpeechRecognition` engine has
no cross-language detection, so it only starts when the user has explicitly picked English or
Tagalog, and a server transcript always outranks a browser one. Browser recognition shares the
microphone audio with the browser vendor, which the voice consent copy and the privacy policy name
next to Cloudflare Workers AI.

## Allowed tools

- `get_account_balances` — balances calculated from recorded transaction ledger entries, optionally filtered to a tenant-owned account.
- `get_period_summary` — income, expenses, net, savings rate, monthly averages, and bounded trends for the trusted date range.
- `get_spending_by_category` — category totals and an optional exact named-category filter.
- `get_budget_vs_actual` — monthly and category budget limits, actual spending, remaining amounts, utilization, and full/partial-month coverage.
- `detect_recurring_charges` — recurring expense patterns and backend-calculated price movement over a labeled trailing analysis window.
- `detect_spending_anomalies` — unusual transactions and category spikes compared with labeled prior windows; returns insufficient history rather than guessing.
- `calculate_debt_payoff` — deterministic avalanche or snowball projections from saved debts or validated hypothetical inputs.
- `calculate_savings_goal` — deterministic target-date contributions from a saved goal or validated hypothetical inputs.
- `list_transactions` — a bounded filtered page of transaction details without notes or internal IDs. It is detail-only and must not be totaled by the model.
- `list_categories` — active category names and kinds.
- `list_subscriptions` — the saved subscriptions and recurring bills (amount, billing cycle, next billing date, status, category, account), the monthly cost of active ones, and which bill within `dueWithinDays` (default 30) of today. Totals count only the workspace currency, as on the Subscriptions page; plans billed in another currency are listed but not added in.
- `get_goals_and_debts` — saved savings goals (target, saved, remaining, progress rounded down, target date, status) and saved debts (balance, APR, minimum payment, balance date, status), with totals for active ones.
- `suggest_transaction_details` — for logging: the user's own entries from the trailing 12 months at a named place (grouped by description, with the usual category, account, typical and last amount), otherwise their most frequent entries; a category matched from the place name when history has none; active categories; and active accounts with their recorded balances.
- `draft_transaction` — resolves an income or expense against active accounts and categories and returns a draft. It writes nothing.
- `propose_action` — resolves a subscription, goal, debt, account, category, budget, or transaction create, edit, delete, archive, status, or balance change against the tenant's own records and returns a proposal (or the missing details). It writes nothing.

There is no SQL, D1, arbitrary HTTP, environment, credential, secret, or import tool, and no tool that writes directly. Tenant identity is injected by the Worker and is never model-visible.

`list_transactions` reads exactly the trusted period when one resolved. With no period it may read only the undated newest-first page, so "show my recent transactions" is answerable while the model still cannot pick its own date window.

## Built-in skills

The chat's starter chips include one-tap check-ups defined in `packages/shared/src/assistantSkills.ts`: Monthly check-in, Review last month, Bills due soon, Find savings, and Goals and debt check-up. A chip sends its prompt as an ordinary message. When the turn policy sees a skill's exact prompt (ignoring case, spacing, and end punctuation), it skips text classification and uses the skill's plan in `apps/api/src/assistant/skills.ts`: fixed required tool groups and, for period-based skills, "this month" or "last month" resolved like the user's own words, so a skill never asks which month.

The Worker reads a skill's groups before the first provider call and hands them to the model as tool results, so a skill answers in one provider call instead of a lookup round and an answer round. The skill's guidance goes in the turn context, not the shared rules, so it never breaks the cached prefix. A skill keeps every other rule: compliance classification runs first, answers are still validated against the tool results, and the model may still call further tools. Every skill group must have a backend read (`TOOL_FOR_GROUP` in `answer-validation.ts`), so payoff and savings projections, which need the user's inputs, are not skills.

## Logging transactions

A message that asks to log something ("log my lunch", "pa-record ng gastos ko") or states spending with a figure or a place ("I spent 250 at Jollibee", "300 na lang natira sa GCash ko") gets the `transaction_entry` tool group instead of the reporting groups, so it never triggers a "which month?" clarification. A stated day is passed along as context. Replies in that flow carry `transactionEntry: true` in their metadata, and the next short answer continues the flow. It ends once the draft is saved, and a follow-up that asks for other records, asks for an explanation, or touches a regulated topic leaves it. Entry turns keep the classified compliance posture and disclaimer.

The model asks only for what is missing (amount, description, category, account, date) and offers answers from `suggest_transaction_details`. When the user does not know the amount, it asks what is left in the account and passes `balanceAfter`, and the Worker computes the amount from `balanceBefore`. The recorded ledger balance has no opening snapshot, so it is never used silently: without `balanceBefore` the tool returns `confirm_balance_before` with the recorded balance, and the model asks the user to confirm or correct it. A result that does not imply a positive amount returns a status instead of a draft. Drafts must be dated today or up to 366 days back.

A reply carries one draft per purchase the user listed, up to five (`ASSISTANT_MAX_TRANSACTION_DRAFTS`): the model calls `draft_transaction` once for each, and a repeat call that restates an earlier one in the same turn (identical, or marked `replacesPreviousDraft` with the same description) replaces it rather than adding a card. Drafts travel in the reply's metadata, addressed by slot: slot 0 is `transactionDraft` (the field installed apps already read) and slot n is `extraTransactionDrafts[n - 1]`. Each draft holds the tenant's category and account ids, which never reach the model or the audit trail, and every slot after the first gets its own `transactionId` up front, because the first draft's row is keyed on the reply's id. The web and mobile chats show one card with **Save transaction** per draft. `POST /api/app/assistant/messages/:id/transaction` takes an optional `{ slot }` (the first draft when absent; other body fields are ignored) and needs the same current consent as a turn: it re-reads the tenant's stored draft for that slot, claims it (`pending` → `saving`), creates the transaction through the normal create path (which re-validates the category, account, and plan access), and records `saved`. A repeat call returns the saved reply without a second row, a call during a live claim gets `409 assistant_draft_in_progress`, and a draft that a later correction replaced gets `409 assistant_draft_superseded`. The model marks a redraft of the same purchase with `replacesPreviousDraft`; the Worker looks in the newest earlier reply that holds drafts and records the draft of the same kind with the same description (or the only one of that kind) as `replacesMessageId` plus `replacesSlot`, and the cards hide that draft's Save button. A draft for a different purchase leaves the earlier one saveable. A correction whose replaced draft is already saved gets `409 assistant_draft_already_saved` (or `409 assistant_draft_in_progress` while that draft's claim is live), so one purchase is never recorded twice, and a failed create returns the draft to `pending`. A claim older than two minutes belongs to a request that died mid-save and may be taken over, so a draft can never stay stuck in `saving`. The takeover finds a row that request already created by its id instead of creating a second one. Mobile then runs a sync so the row reaches the local workspace. The flow ends once every draft of the last reply is saved.

Answer validation rejects a reply in this flow that claims the draft was saved, added, or logged. If the model keeps failing validation after a draft exists, the Worker restates every draft from the tool results; a reply that falls back to the generic refusal carries no draft.

## Changing subscriptions, goals, debts, accounts, categories, budgets, and transactions

A message that asks to add, change, cancel, delete, or archive a subscription, savings goal, debt, or account, or to set an account balance ("add a Netflix subscription for 549 monthly", "delete my Visa debt", "idagdag ang goal na Trip") gets no reporting tool group, so it never triggers a "which month?" clarification. Replies in that flow carry `assistantActionFlow: true`, and the next short answer continues it until the change is applied.

The model asks only for what is missing and never invents an amount, date, rate, or account. It calls `propose_action` with names and exact decimals (a debt's APR is a percentage). The Worker resolves a target by name against the tenant's own records (an exact name wins, otherwise a single partial match), resolves a subscription's category and account against active ones, converts amounts with `parseAmountToMinor`, and validates the result with the same shared zod input schemas the app's forms use. It returns `missing_details`, `target_not_found`, `target_ambiguous`, `category_not_found`, `account_not_found`, or `invalid` for the model to explain, or `ready`. Ids stay out of the result the model and the audit trail see.

A ready proposal travels in the reply's metadata as `assistantAction` (status `pending`, a server-written summary, and the record id and validated input). The web and mobile chats show it as a card: **Confirm**, or **Delete** for a deletion. `POST /api/app/assistant/messages/:id/action` takes no fields and needs the same current consent as a turn. It re-reads the tenant's stored proposal, claims it (`pending` → `saving`), runs the normal repository create, update, status, or remove, and records `done`:

- A repeat call returns the finished reply without applying it again, and a call during a live claim gets `409 assistant_action_in_progress`.
- Only the newest proposal in a thread can be confirmed. An earlier one gets `409 assistant_action_superseded` and its card hides the button, so a correction ("make it 600") never applies both.
- A failed apply releases the claim so the user can retry. A claim is never taken over, because a create has no id to key on; a request that died mid-apply leaves `saving`, and the error tells the user to check their list.
- Cancelling or reactivating a subscription is the `canceled` / `active` status; deleting keeps past transactions.

Answer validation rejects a reply in this flow that claims the change was added, updated, or deleted. If the model keeps failing validation after a proposal exists, the Worker restates the proposal from the tool result. Mobile runs a sync after Confirm so the change reaches the local workspace.

Accounts follow the same flow with the app's own rules:

- A new account takes a name and a type and starts at zero (a starting balance is a separate follow-up proposal, so one confirm never half-applies). A duplicate active name is refused, and renaming or retyping goes through the normal update. "Delete" archives the account, as the app does, and permanent accounts are refused.
- **Set balance** (`adjust_balance`) stores only the target balance. When it is applied, the Worker re-reads the account's current balance, books the difference as the same "Balance adjustment" transaction the Adjust balance dialog creates (dated today in `ASSISTANT_TIME_ZONE`, default `Asia/Manila`), and keys it on the reply's id. If the balance already matches by then, nothing is booked. The card summary shows the balance at proposal time, so a balance that moved in between changes the amount booked.
- Balances are ledger balances (see Account balances), so setting one records an adjustment rather than overwriting history.

Categories, budgets, and recorded transactions use the same flow:

- A category can be added (name and income or expense kind, with a default color), renamed, or archived. Built-in and plan-locked categories are refused, and a name already in use is refused.
- **Set budget** (`set_budget`) replaces one expense category's limit for a month (the current month unless a date names another); a limit of 0 removes it. It uses the same upsert as the Budgets page.
- A transaction is found by its description (`target`), narrowed by `onDate` and `matchAmount`. Several matches return `target_ambiguous` with up to five date and amount candidates, so the model asks which one. Edits change only the named fields (description, amount, date, category, account) through the normal update, which re-validates references and debt links. Transfers can be deleted but not edited. A delete removes both legs of a transfer and gives a linked debt payment back, as the app does.

Not yet available through chat: workspace settings (currency).

### How-to questions

A question about using the app ("how do I import a statement?", "paano mag-export ng transactions") is answered from `apps/api/src/product-help.ts`, the same product notes Zoption Support uses, so the two never disagree. The turn policy recognizes it by a how-to opener followed by a product task verb (add, import, export, change, cancel, and similar), requires no tool group, and never asks for a reporting period. A spending question that merely starts with "how" ("how much did I spend") stays a records question. The prompt tells the model to name the exact page or control in a few short sentences and to say so when the notes do not cover something rather than invent steps. Regulated-topic redirects still run first.

## Account balances

Account balances are sums of the user's recorded transaction ledger entries. They are not live bank balances and Zoption does not currently store an opening-balance snapshot.

- A balance can omit activity that occurred before the user began recording or importing transactions.
- An account with no recorded ledger entries appears as zero, which does not prove the real-world account has a zero balance.
- Imported and manually entered transactions affect the calculated ledger balance.
- The assistant always discloses the ledger/opening-balance limitation when reporting balances.

## Goals and debts

Users manage savings goals and debt records on the **Goals & debt** page. Chat can propose creating, editing, or deleting them, but only the user's Confirm tap applies the change (next section); it never extracts them from conversation on its own.

- Savings goals contain a target, current saved amount, target date, and status. Required monthly contributions use integer-centavo ceiling division and assume no investment return.
- Debt records contain a balance, fixed APR, minimum payment, balance-as-of date, and status. Avalanche and snowball projections apply monthly interest, pay minimums first, roll released payments forward, use stable tie-breakers, detect non-amortizing inputs, and stop at a 600-month safety cap.
- Projections are educational estimates based on the saved or hypothetical inputs; they are not lender statements or guaranteed outcomes.

## Compliance and disclaimers

Budgeting, cash-flow, savings, and debt-planning support are allowed. Investment, tax, retirement, insurance, estate, and legal topics are limited to general education. A request for a personalized regulated recommendation receives a deterministic jurisdiction-neutral redirect to an appropriately qualified professional.

The assistant surface always displays an educational-use notice. Topic-specific disclaimers come from structured backend metadata, not model-authored legal text.

## Data quality and provenance

Each financial tool returns structured source and data-quality metadata. Relevant signals include thin history, uncategorized or unassigned records, possible exact duplicates, legacy import provenance, possible merchant/category inconsistency, and possible coverage gaps. Heuristic findings are labeled as possible, not certain.

Aggregates count only the workspace currency (`tenants.currency`, PHP when unset), the same rule the dashboard and plans follow. Period summaries, spending by category, budget versus actual, recurring charges, and spending anomalies drop rows in the other currency before summing and format every amount with the workspace currency code. Amounts are never converted. When rows were left out, the result carries an `other_currency_excluded` signal counting the left-out rows the tool would have summed (expenses, or income other than opening balances and expenses for the period summary) and the status is at least `limited`, so the model says the other currency is not included. Answer validation rejects an amount labelled with one currency code when the tools gave that amount only in the other (`currency_mismatch`). Account balances and listed transactions label each amount with its own currency; saved debts and goals have no currency of their own and use the workspace currency.

Assistant responses can display:

- the requested and comparison periods;
- canonical account, category, goal, or debt filters;
- record counts;
- data-quality status and limitations; and
- an expandable **Data used** view.

Historical messages without structured metadata continue to render normally.

## Consent, retention, and deletion

Assistant consent is versioned. Consent version 8 explains that the question and necessary tenant-scoped financial context may be sent to the configured AI provider (DeepSeek by default; the consent copy and the Privacy Policy say "third-party AI provider" and name no provider or model, so switching to a provider that receives the same data needs no copy change; a switch that changes what is sent or how it is used needs a Privacy Policy update first); that validated tool arguments plus compact sanitized results are retained with the chat for up to 90 days; that remembered facts and the payoff preference are kept until the user deletes them or their account, while conversations and their sanitized audit snapshots still expire 90 days after the last message in the chat; that PostHog receives metadata-only AI operational events without question, answer, financial, tool-payload, credential, or internal-identifier content; and that those PostHog events are subject to the current 12-month project retention plan. It also says the assistant can prepare transaction drafts and propose changes to subscriptions, goals, debts, accounts, categories, budgets, and recorded transactions, and that only the user's Save or Confirm tap applies one; version 7 still said the assistant could not edit or delete records, so version 8 asks every user to accept that change. Existing users must accept version 8 before another assistant turn, a draft save, or a confirmed change.

Users can delete one chat or all chats sooner. D1 foreign-key cascades remove messages, assistant runs, and tool-call snapshots with the thread. A daily Worker cron deletes expired threads in bounded batches, and thread listing also performs tenant-scoped lazy cleanup. PostHog metadata has a separate lifecycle under the current 12-month project event-retention plan. PostHog controls provider-side retention enforcement and deletion timing, and deleting a D1 chat does not delete its anonymous PostHog events.

## Assistant memory

The assistant keeps a tenant-scoped memory so users do not have to repeat durable facts in new chats:

- **Preferences** can be set in the assistant Memory panel and are remembered across threads: the debt payoff strategy (avalanche, snowball, or no preference) plus the response detail and coaching tone that the planning page also edits.
- **Facts** are extracted after each completed provider-backed turn by a deterministic server-side pass (debt strategy, emergency/savings targets, monthly budget caps, checking buffers, payday schedules, and recurring bills, including Tagalog/Taglish aliases). Only statements become memories: extraction runs per sentence, so a question is ignored while a statement beside it still counts, and one-off requests, bare dates, and balance snapshots are ignored. Sensitive values (bank/e-wallet numbers, emails, phones, CVV/OTP, secrets) and prompt-injection content are rejected before persistence. When a turn contains durable signals, a capped, bounded model-assisted pass enriches the facts — including turns where the deterministic pass already stored one — and records them under one canonical key per concept (the debt payoff preference is always `debt_strategy`, for example) with supersede tracking; it is limited per tenant and never fails a completed turn. Saying “forget my budget” or “forget everything” removes the matching facts, while “don’t forget my budget” is a reminder and changes nothing.
- **Thread summaries** roll forward each turn (prior summary plus the latest user/assistant exchange, tail-kept and capped) to preserve older conversation context beyond the bounded history sent to the model.

Payoff wording is stored under two keys: `debt_strategy` is the preference the Memory panel control writes and only ever holds `avalanche` or `snowball`, while `debt_rule` holds any other payoff rule as a fact, so a learned rule can never shadow the control.

Memories live in `assistant_memories` (kind `preference`, `fact`, or `summary`), are stored as sanitized untrusted text, and record the thread they came from. Facts and preferences are permanent: they carry no expiry and are removed only when the user deletes a fact, clears memory, says “forget everything”, or deletes the account. Thread summaries keep the 90-day lifecycle, because they embed raw chat text and belong to a thread that expires on its own schedule. Storage is capped at 50 facts per tenant with oldest-first compaction; preferences and facts the user stated or edited (`source = 'user_stated'`) are never evicted. Individual facts can be edited or deleted from the Memory panel, which labels each fact and names its source thread. In the model prompt, memory is marked as data, never instructions: it may personalize context and tone but never satisfies a required tool group and never replaces a tool lookup (saved goals and debts are always read fresh through the approved tools).

## AI usage pool

Free tenants receive 500 billable AI actions per Manila calendar month, and Pro tenants receive 2,000. One action is one AI operation the tenant asked for, with no weighting between features: assistant chat generation, voice transcription, spoken replies, receipt scanning, PDF statement entry, and transaction voice entry all draw on the same pool and the same `ai_usage` row in `billing_monthly_usage`. An operation that fans out to several provider calls still costs one action, and an assistant turn can make up to four, so the pool bounds operations rather than provider spend. Each consume is a single UPSERT whose BEFORE INSERT/UPDATE trigger raises `billing_monthly_limit_reached` at the cap, so the allowance is enforced atomically and a request that exceeds it never reaches a provider.

Deterministic clarifications, date-resolution prompts, and compliance redirects make no provider call and consume nothing. Every other path consumes immediately before its provider call, so an upstream timeout or provider failure still counts. The pool resets at the Manila month boundary; file imports keep their separate 1 Free / 10 Pro allowance, and the live transcription WebSocket stays Pro-only and also draws one action each time a socket opens (limits in `docs/voice-live.md`).

The monthly spending report email (`apps/api/src/monthly-report/`), sent monthly on Budget and Pro and as a yearly sample on Free, uses the assistant's active provider and model, with no tools, and draws one action per report before its provider call. The model gets only the formatted totals the email itself shows (month totals, the month before, top five categories), never transaction descriptions or notes; category names are fenced as data. Its reply is cut to plain text without links or addresses and dropped if it states a figure the app did not give it. When the pool is used up, `ASSISTANT_ENABLED` is not `true`, or the call fails, the report goes out without the AI section.

The legacy 14-day assistant cycle (`billing_assistant_cycle_usage`) is retired: migration `0059` carries the current month's assistant question count into `ai_usage`, deletes the old per-feature rows, and drops the cycle table.

Local development and CI can set `ASSISTANT_PROVIDER=stub` to route provider-backed turns to a deterministic offline stub that still runs the real tool loop and answer validation, with no key and no network access. The flag is ignored when `POSTHOG_AI_ENVIRONMENT=production`, so the stub is never selectable in production.

## Security controls

- Supabase credentials and sessions remain in Supabase and the browser's authenticated session flow.
- `DEEPSEEK_API_KEY` and `POSTHOG_PROJECT_TOKEN` are Worker secrets and never appear in browser configuration, D1, tool payloads, or logs.
- PostHog uses random telemetry-only IDs as `distinct_id`, sets `$process_person_profile` to `false`, disables GeoIP enrichment, replaces the capture source address with the non-routable `0.0.0.0` placeholder, sends no identify/group events, and has no stable user, tenant, thread, message, request, or D1 run identifier.
- PostHog capture is one bounded batch scheduled with Cloudflare `waitUntil()`, uses a short timeout, and is best-effort; capture failure cannot change an assistant result, error mapping, D1 cleanup, or readiness.
- AI usage is consumed only immediately before a provider-backed turn; deterministic clarifications and compliance redirects do not consume an AI action.
- One short lease prevents concurrent sends in the same thread.
- Client request UUIDs make completed turns idempotent.
- Tool names, JSON arguments, result size, history size, date ranges, page sizes, provider calls, and total tool calls are bounded.
- Stored names and transaction descriptions are untrusted data, not instructions.
- Assistant output and metadata are rendered as React text, not HTML.
- Operational logs contain status and diagnostic categories, not messages, tool payloads, account names, transaction descriptions, JWTs, or keys.

## Prompt caching

Every provider call sends the tool definitions and two system messages: `ASSISTANT_RULES_PROMPT` in `apps/api/src/assistant/prompt.ts`, which is byte-identical for every user and turn, then this turn's context (trusted policy, profile, memory, goal, and date). Providers cache requests by prefix, so the tools and rules (most of the input) are cache reads after the first call. Nothing per-turn may be interpolated into the rules; that would make every call a cache miss.

- Chat-completions providers receive the two system messages joined, rules first. DeepSeek, OpenAI, and Gemini cache prefixes automatically.
- Anthropic receives them as two `system` blocks with a `cache_control` breakpoint on the rules, plus top-level `cache_control` so a turn's follow-up calls after a tool round reread the conversation from the cache.
- Each provider's cache-hit count is reported as `cachedPromptTokens`, which reaches PostHog AI Observability as `$ai_cache_read_input_tokens`. `promptTokens` always counts every input token, cached or not.

## Configuration

Non-secret Worker variables:

- `ASSISTANT_ENABLED=true`
- `DEEPSEEK_MODEL=deepseek-flash`
- `ASSISTANT_TIME_ZONE=Asia/Manila`
- `ASSISTANT_PROVIDER_TIMEOUT_MS=12000`
- `ASSISTANT_OVERALL_TIMEOUT_MS=25000`
- `ASSISTANT_VOICE_ENABLED=true` in Preview and Production
- `ASSISTANT_VOICE_REVIEW_REQUIRED=true` in Preview and `false` in Production
- `ASSISTANT_VOICE_PROVIDER_TIMEOUT_MS=30000`
- `FISH_AUDIO_TTS_MODEL=s2.1-pro-free`
- `POSTHOG_AI_OBSERVABILITY_ENABLED=false` until the target environment is verified
- `POSTHOG_HOST=https://us.i.posthog.com`
- `POSTHOG_AI_ENVIRONMENT=preview` or `production`

`DEEPSEEK_MODEL` is only the fallback used when no active configuration can be read from D1; the active configuration in the admin UI is what serves traffic. Keep it on `deepseek-flash`, DeepSeek's moving alias for its current Flash release. `deepseek-chat` was retired in July 2026 and `deepseek-v4-flash` in September 2026, when V4.1 Flash shipped. The code default lives once, as `DEFAULT_ASSISTANT_MODEL` in `packages/shared/src/types.ts`. AI Observability is server-side only: `$ai_generation` events never go through the browser. The consent-gated browser PostHog client in `apps/web/src/analytics/` is a separate web-analytics channel (`docs/analytics.md`) and must never carry assistant content.

The admin UI (`AI & Voice Models`) is the preferred way to test models: add a credential for `deepseek`, `openai`, `anthropic`, `gemini`, `meta`, or `muse_spark`, create a configuration with an allowlisted model, then activate it. Direct Worker secrets below remain as the legacy fallback for one release.

To try a model outside the curated list, open Add configuration for the assistant service, enter the key (or pick a saved one), and choose Fetch live models. The key is used for one vendor listing call and never stored by the fetch. Pick the model from the merged list and save; assistant configs accept any model from a known provider, while voice services stay pinned to their allowlists. Only models that support tool/function calling work with the assistant loop — embeddings, TTS, and vision-only models from a live listing will fail turns, so prefer chat models.

When a vendor retires a model, no deploy is needed. Open the active configuration's Edit dialog, choose Fetch live models (it warns when the provider no longer lists the current model), pick the replacement, and save. The change takes effect at once because saving invalidates the provider registry cache. To move to a different provider, add a configuration for that provider with its key, activate it, then delete the old one. Credentials are created, rotated, and deleted from the same page.

Set the provider secrets separately for preview and production:

```bash
pnpm --filter @zoption/api exec wrangler secret put DEEPSEEK_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put OPENAI_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put ANTHROPIC_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put GEMINI_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put META_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put MUSE_SPARK_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put DEEPSEEK_API_KEY \
  --config wrangler.deploy.jsonc \
  --env production

pnpm --filter @zoption/api exec wrangler secret put POSTHOG_PROJECT_TOKEN \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put POSTHOG_PROJECT_TOKEN \
  --config wrangler.deploy.jsonc \
  --env production
```

Voice mode additionally requires `FISH_AUDIO_API_KEY` as a separate Worker secret in each enabled environment:

```bash
pnpm --filter @zoption/api exec wrangler secret put FISH_AUDIO_API_KEY \
  --config wrangler.deploy.jsonc \
  --env preview

pnpm --filter @zoption/api exec wrangler secret put FISH_AUDIO_API_KEY \
  --config wrangler.deploy.jsonc \
  --env production
```

Voice transcription requires an `AI` binding named `AI` in both the Preview and Production Wrangler environments.

For local development, put provider secrets in ignored `apps/api/.dev.vars`. Never use a `VITE_*` variable for either key. Keep local PostHog capture disabled unless explicitly testing it. Enable Preview first, inspect the raw event JSON for the metadata allow-list, confirm no person profile is created, verify and disclose the project's actual event-retention plan, require the matching consent version, and only then enable Production. The current rollout uses PostHog's 12-month event-retention plan and assistant consent version 8.

## Failure behavior

Provider timeouts, outages, invalid responses, and blocked responses are mapped to stable user-safe API errors. DeepSeek response bodies and authorization headers are not returned or logged. The only provider error body any client reads is Anthropic's HTTP 400, which is how Anthropic reports an unfunded account: at most a few KB are matched against a credit-exhaustion marker and then discarded without reaching errors, logs, telemetry, or diagnostics. PostHog receives only stable error kind/reason categories and an HTTP status when known; capture errors and response bodies are ignored. `/health` checks D1 only and does not depend on DeepSeek or PostHog availability.

The assistant provides educational budgeting and financial-wellness information, not personalized financial, investment, tax, legal, retirement-allocation, or insurance advice.
