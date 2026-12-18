# Kan — commerce platform for Ugandan shops

**Active execution rule (D54, 2026-11-26):** Follow the sequential plan in `IMPLEMENTATION_PLAN.md`. Step 01 is an accepted documented baseline; authenticated reference details remain deferred and unverified. Step 03 is verified deployed. D56 (2026-11-28): defer Step 04 live Resend acceptance; keep it incomplete. Step 05 is verified deployed at 9e1adf3. Step 06 is verified deployed at da8b89a. Step 07 is verified deployed at 541f757. Step 08 physical Android/PC sync acceptance passed on 2026-11-30; see STEP08_DEVICE_ACCEPTANCE.md. Step 09 recovery is verified deployed at 65ca3ad; seven real shop days remain pending until the field test. Step 10 is verified deployed at 09caa4f; see STEP10_CATALOGUE_ACCEPTANCE.md. Step 11 is verified deployed at aa53c92. D61 authorizes Step 12 batch/expiry accounting while K09.06 seven real shop days remain deferred at 0 verified. D62 locks batch allocation/cost policy. Step 12 is verified deployed at 75725c9 (CI 46478240358 and acceptance/batches passed). Step 13 is verified deployed at 9d1445a (CI 46575414804 and acceptance/warehouses passed). Step 14 is verified deployed at bb2247f (CI 46602582989 and acceptance/transfers passed). Step 15 is verified deployed at 42e28e4 (CI 46644765053 and acceptance/suppliers passed). Step 16 is verified deployed at f7001ae (CI 46665652866 and acceptance/purchasing passed). Step 17 is verified deployed at 22d1d4c (CI 46699243917 and acceptance/pricing passed). Step 18 is verified deployed at 19da214 (CI 46848111006, production API and browser passed). Step 19 is verified deployed at e5526f2 (CI 46859893619 and production API passed). D70 authorizes Step 20 receipt and invoice delivery only. Resend delivery remains deferred. Full Konna parity, one step at a time, and all Uganda/offline safeguards remain required.
Working brand: **Kan**. Folder name stays `SME Management System`.

This folder is the **source of truth** for product, architecture and implementation. A builder agent works from these files, not from chat memory.

**Status:** Step 32 merchant discovery (D78), preserving the D51 audit safeguards. Step 10 catalogue is verified deployed; the former claim that all Phases 0–7 were complete is withdrawn. Online orders, native clients and partner features are not signed off. See [HANDOFF.md](HANDOFF.md) for current verification and limitations.

**Live (temporary Vercel URL):** https://kan-sme.vercel.app · Repo: https://github.com/okechbrian/kan

---

## What this is

Kan is an Uganda-first, multi-tenant commerce platform built on the existing offline till:

- Sell at the counter with **no internet** (the proven Duuka core)
- Keep stock, credit (deni) and the till close correct
- Later: online store, payments, analytics, native apps, merchant discovery
- One owner, many shops; each till device bound to one shop

It is **not yet** a full ERP, bank, tax system or AI product. Those are scoped in `KAN_SCOPE.md` and gated by `DECISIONS.md`.

---

## Doc map

| File | Purpose | Who reads it |
|---|---|---|
| [HANDOFF.md](HANDOFF.md) | Start here after a session break | Everyone |
| [KAN_SCOPE.md](KAN_SCOPE.md) | **The entire product scope**, teardown, roadmap, tool audit | Everyone |
| [AGENTS.md](AGENTS.md) | Rules for the coding agent | Builder agent |
| [WORKING_METHOD.md](WORKING_METHOD.md) | Planning chat vs builder split | Humans + agents |
| [PRODUCT_VISION.md](PRODUCT_VISION.md) | Problem, users, success, non-goals | Everyone |
| [DOMAIN.md](DOMAIN.md) | Duka workflows, glossary, entities (still the till's rulebook) | Builder agent |
| [RESEARCH.md](RESEARCH.md) | Uganda shop / POS / connectivity evidence | Humans |
| [LOCKED_PLAN.md](LOCKED_PLAN.md) | What is locked **right now** | Everyone |
| [APPROACHES.md](APPROACHES.md) | Original A/B/C (historical) | Humans |
| [UI_MAP.md](UI_MAP.md) | Screens and copy (Kan web + preserved till) | Builder agent |
| [SYNC.md](SYNC.md) | Thin sync + many shops | Builder agent |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | Release roadmap R0–R11 | Builder agent |
| [DECISIONS.md](DECISIONS.md) | Locked decisions and open questions | Everyone |

A decision made in chat must be written into `DECISIONS.md` the same day. Chat is not the source of truth.

---

## Locked direction

- Brand **Kan**; Uganda first; **UGX integers only**.
- No owned domain: deploy on Vercel Hobby `*.vercel.app` via `NEXT_PUBLIC_SITE_URL` until a domain is bought.
- First shippable release: public site + dashboard shell. No fabricated data anywhere.
- Banking, crypto and AI: partner or defer — never fake.
- The offline till stays working; cloud features must never block a sale.

Build order: R0 re-lock → R1 site/shell → R2 platform → R3 commerce → R4 payments → R5 store → R6 channels → R7 analytics → R8 clients → R9 verticals → R10 AI/partners → R11 launch ops.

---

## What a builder agent must not do

- Invent features outside `KAN_SCOPE.md`
- Show fake revenue, fake testimonials or fake customer counts
- Assume Western retail (barcode required, card mandatory, email login for attendants)
- Treat the internet as always available
- Store money as floating point
- Re-enable the old Duuka-only scope without a new decision

---

## Run locally

```bash
cd "C:\Users\y\OneDrive\Desktop\New folder\SME Management System"
npm install
npm run lint
npm run typecheck
npm run test
npm run dev
```

TLS/proxy note: `npm install` has failed with `ERR_SSL_CIPHER_OPERATION_FAILED` on forced-proxy networks. Use a normal network if that happens.

## Next step

Follow HANDOFF.md and D56. Step 05 is verified deployed. Step 06 is verified deployed at da8b89a. Step 07 is verified deployed at 541f757. Step 08 physical Android/PC acceptance passed, including scoped cleanup. Step 09 recovery is verified deployed at 65ca3ad; seven real shop days stay pending (D57). Step 10 is verified deployed at 09caa4f; Step 11 is verified deployed at aa53c92. Step 12 is verified deployed at 75725c9. Step 13 is verified deployed at 9d1445a and Step 14 at bb2247f. Step 15 is verified deployed at 42e28e4. Step 16 is verified deployed at f7001ae. Step 17 is verified deployed at 22d1d4c. D69 authorizes Step 19. Seven real shop days remain deferred and unverified. Resend live delivery remains deferred. Deferred reference work stays tracked; automated multi-token checks do not establish physical two-device field sign-off.

## Cloud database and testing

Use hosted Neon PostgreSQL for server data in production and development. Do not use Docker or locally hosted PostgreSQL for this project, including tests. Run database-backed tests against a dedicated non-production Neon project or branch containing synthetic fixtures, using a separate connection string. Verify the target before running schema changes or fixtures. If a test target is unavailable, run the database-free checks and report database acceptance as pending.

Keep the existing browser IndexedDB store for offline sales and queued sync. It is part of the till, not a local PostgreSQL server.
