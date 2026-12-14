# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Zoption primarily serves individual budgeters who want a private place to understand and manage their own spending.

## Product Purpose

Zoption helps people import or record transactions, understand spending patterns, set budgets, track recurring expenses, and make more deliberate financial decisions.

## Operating Context

People use Zoption as an authenticated personal workspace. Supabase owns identity, credentials, sessions, and user-facing account metadata. Cloudflare D1 stores tenant-isolated financial data used by the application.

## Capabilities and Constraints

- Account and financial features require an active authenticated session.
- Supabase user IDs establish application ownership; user-editable metadata is presentation-only and must never control authorization, tenant selection, or data access.
- The browser uses only a Supabase publishable key. Privileged account administration credentials must never be exposed to it.
- Account Settings offers coordinated permanent deletion of the authenticated D1 workspace, owned avatar, and Supabase Auth identity, with fail-closed retry handling when a provider step remains pending.
- The AI Financial Assistant never writes on its own. It can draft an income or expense for the user to review, and only the user's Save tap adds it. Zoption calculates financial results from the authenticated tenant; the AI provider only interprets questions and explains verified tool output.
- Assistant use requires current versioned provider data-sharing consent. Chat messages and sanitized audit snapshots share a 90-day thread-retention window unless deleted sooner. Remembered facts and the debt payoff preference are kept until the user deletes them or their account.
- Account balances are calculated from recorded transaction ledger entries. They are not live bank balances and have no opening-balance snapshot.
- Users explicitly manage savings goals, debt-planning records, and assistant coaching preferences; chat can read but never mutate them.

## Brand Commitments

The product is named Zoption. Account and financial language should be direct, calm, and explicit about the result of sensitive actions.

## Product Principles

- Keep personal financial data private and clearly scoped to its owner.
- Make consequential account actions understandable before they happen.
- Report success, pending confirmation, and failure states honestly.
- Keep AI answers brief, evidence-led, and explicit about date ranges, data-quality limitations, provenance, and ledger coverage.
- Preserve familiar, low-friction workflows for routine financial management.
