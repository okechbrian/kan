# AGENTS.md — rules for the coding agent

For showing Kan to shops, making the shop demo video, or the daily growth tasks, read `GROWTH_NOTES.md`. That file is outreach notes. It does not authorize a new product step.

**Active execution rule (D54, 2026-11-26):** Follow the sequential plan in `IMPLEMENTATION_PLAN.md`. Step 01 is an accepted documented baseline; authenticated reference details remain deferred and unverified. Step 03 is verified deployed. D56 (2026-11-28): defer Step 04 live Resend acceptance; keep it incomplete. Step 05 is verified deployed at 9e1adf3. Step 06 is verified deployed at da8b89a. Step 07 is verified deployed at 541f757. Step 08 physical Android/PC sync acceptance passed on 2026-11-30; see STEP08_DEVICE_ACCEPTANCE.md. Step 09 recovery is verified deployed at 65ca3ad; seven real shop days remain pending until the field test. Step 10 is verified deployed at 09caa4f; see STEP10_CATALOGUE_ACCEPTANCE.md. Step 11 is verified deployed at aa53c92. D61 authorizes Step 12 batch/expiry accounting while K09.06 seven real shop days remain deferred at 0 verified. D62 locks batch allocation/cost policy. Step 12 is verified deployed at 75725c9 (CI 46478240358 and acceptance/batches passed). Step 13 is verified deployed at 9d1445a (CI 46575414804 and acceptance/warehouses passed). Step 14 is verified deployed at bb2247f (CI 46602582989 and acceptance/transfers passed). Step 15 is verified deployed at 42e28e4 (CI 46644765053 and acceptance/suppliers passed). Step 16 is verified deployed at f7001ae (CI 46665652866 and acceptance/purchasing passed). Step 17 is verified deployed at 22d1d4c (CI 46699243917 and acceptance/pricing passed). Step 18 is verified deployed at 19da214 (CI 46848111006, production API and browser passed). Step 19 is verified deployed at e5526f2 (CI 46859893619 and production API passed). Step 20 production acceptance passed. Step 25 is verified deployed at 5883132 (CI 47623261114). Step 26 is verified deployed at 4c38d2c (CI 47628998552). Step 27 is verified deployed at 840e642 (CI 47820521410). Step 28 is verified deployed at 29a3c39 (CI 47830128861). Step 29 CI passed at 59596b4 (run 47838877253). Step 30 CI passed at b50517d (run 47845798960). Step 31 CI passed at 17333c3 (run 47858746319). Step 32 CI passed at 9bb1f24 (run 48247505257). Step 33 CI passed at eefc15f (run 48308628299). Step 34 CI passed at ab9e448 (run 48329647066). Step 35 CI passed at 2558c13 (run 48335606628). Step 36 CI passed at afc9e3a (run 48341802543). Step 37 CI passed at 84b94df (run 48410302771). Step 38 CI passed at abc9fb6 (run 48642589195). Step 39 CI passed at a24ea12 (run 48857288061). Desktop till CI passed at 7db1ff3 (run 49093565950) and Vercel deployed it. Step 40.01 groceries CI passed at 32eb09f (run 49097092708) and Vercel deployed it. Step 40.02 kiosks CI passed at dbe8c3d (run 49099293208) and Vercel deployed it. Step 40.03 food shops CI passed at d10678f (run 49100979443) and Vercel deployed it. Step 40.04 bars CI passed at e268284 (run 49102824882) and Vercel deployed it. Step 40.05 SMEs CI passed at 5b90128 (run 49104586204) and Vercel deployed it. Step 40.06 pharmacy CI passed at c24f5dd (run 49115544058) and Vercel deployed it. Step 40.07 bakeries CI passed at 4ec7152 (run 49119718816) and Vercel deployed it. Step 40.08 restaurants CI passed at 756b4c5 (run 49824030892) and Vercel deployed it. Step 40.09 spas and salons CI passed at bb258e5 (run 49833392128) and Vercel deployed it. Step 40.10 laundries CI passed at e27e427 (run 49850811983) and Vercel deployed it. Step 40.11 superstores CI passed at 861157d (run 49868599872) and Vercel deployed it. Step 40.12 fashion shops CI passed at 71304de (run 49984104472) and Vercel deployed it. Step 40.13 agro-based products CI passed at 0521ca9 (run 49990728977) and Vercel deployed it. Step 40.14 electrical and electronics CI passed at 92bf557 (run 50021664270) and Vercel deployed it. Step 40.15 furniture delivery CI passed at 49576d5 (run 50049305203) and Vercel deployed it. D101 authorized local Step 40.16 factory production. D102 authorized local Step 41.01 Sales Report. D103 authorized Step 41.02 Transactions. Step 41.03 Customers and deni passed CI and deployed at 61ac486 (run 50258297546). Step 41.04 Expenses passed CI and deployed at fc4924b (run 50280789338). D108 authorized Step 41.05 Inventory valuation. D109 authorized Step 41.06 Purchases. D110 authorizes sequential work through the remaining eligible reports. Step 41.07 Refunds and voids deployed at 86a8d4b. Step 41.08 Staff sales deployed at 8f4d2a6. Step 41.09 Warehouses deployed at 188bbe3. Step 41.10 Restock queue deployed at 6110ec5. Step 41.11 Stock transfers deployed at 18fed64. Step 41.12 Account statement deployed at 5b821ff. Step 42 Live Dashboard deployed at e8eae1f. Step 43.01 new-order notifications deployed at 41dd6cc. Step 43.02 verified staff alerts deployed at 640b653. Step 43.03 branch stock exhaustion deployed at 8d48f84. Step 43.04 least purchased deployed at 96bfa86. Step 43.05 till close report notifications deployed at ed9e1ce. Step 43.06 near-expiry notifications deployed at 2881686. Step 43.07 most-purchased notifications deployed at 988ddcd. D120 Step 44 scheduled branch sales and CSV verified in production. Step 46 PWA deployed at 9ae614c, CI 50776805448 passed on retry. D122 Android preview passed emulator checks at 812ff92. D123 iOS simulator preview passed at e4b20b6. D124 Windows preview passed at 3f323ea. D125 scanner software passed at 7c026e1. Physical scanner testing stays pending. D126 printer software passed at a0c1957. Physical printer testing stays pending. D127 drawer software passed at bf36ecc. Physical drawer testing remains pending. D128 touchscreen software passed at 720bb82. All physical hardware checks remain pending. D129 authorizes only Step 51 tenant-data AI assistant. Physical phone checks and Step 45 remain pending. Existing deferrals remain in force. Resend delivery remains deferred. Full Konna parity, one step at a time, and all Uganda/offline safeguards remain required.
You are implementing **Kan**, an Uganda-first commerce platform built on the existing offline till. The former product name was Duuka; the till engine and its rules are preserved.

Read these files before any code:

1. `README.md`
2. `HANDOFF.md`
3. `KAN_SCOPE.md` — the entire scope
4. `LOCKED_PLAN.md` — what is locked right now
5. `DECISIONS.md` — D40–D47 supersede the older Duuka-only decisions
6. `DOMAIN.md` — duka rules (still authoritative for the till)
7. `UI_MAP.md` — Part A (Kan web), Part B (till)
8. `IMPLEMENTATION_PLAN.md` — Kan program R0–R11
9. `SYNC.md` (from the old Phase 6)
10. This file

Work on **one release at a time**. Current authorized work is **D129 Step 51 tenant-data AI assistant**. Steps 21–24, live Resend, and the seven real shop days remain pending. Preserve the D51 audit safeguards in the till and sync; do not start another sequential step. Konna is a structural reference only: never copy its copy, branding, testimonials, numbers or legal text. Banking, crypto and AI are partner-or-defer — never simulated.

## Mission

D52: Full Konna tool coverage is the product target. A smaller grocery MVP is an interim milestone only; do not silently remove tools from the agreed scope.

Build only the locked approach’s current phase. The user will field-test this in a real shop. Correctness of money and stock beats beautiful UI.

## Hard rules

1. **Docs win.** If you want a feature that is not in the docs, do not add it. Write a question instead.
2. **No stack improvisation.** Use the stack in `IMPLEMENTATION_PLAN.md` for the locked approach.
3. **UGX is an integer.** Never `number` floats for money. Format with thousands separators for display.
4. **Offline sales must work** (Approach A). A failed fetch must not block completing a sale.
5. **Do not require email** for attendants. PIN only.
6. **Do not require barcode, printer, or GPS.**
7. **Do not add URA/EFRIS or WhatsApp POS.** AI, billing, online store and native apps are in `KAN_SCOPE.md` but may only be built at their locked release (R2+ / R5+ / R8+ / R10). Multi-shop UI stays after the till and sync work. Seed one demo shop but put `business_id` + `shop_id` on rows from day one.
8. **Negative stock is allowed** with a warning. Never block a sale because stock is 0.
9. **Credit sale requires a customer.** Cash sale must not.
10. **Void is owner-only** and must reverse stock and deni. No silent deletes.
11. **`.env` secrets never committed.** `.env.example` is fine.
12. **No `console.log` in production paths.**

## Money helper

Implement a tiny module and use it everywhere:

- `ugx(n: integer) -> string` e.g. `UGX 50,000`
- All persistable amounts: integer
- Tenders on a sale must sum to `sale.total`

## UI rules

- Mobile first. Design at 360px width first
- Minimum tap target ~44px, prefer larger for product tiles
- High contrast, readable outdoors
- Fast-mover grid on the sell screen — not a tiny HTML table
- English UI unless `DECISIONS.md` says to add Luganda labels
- Empty states must tell the keeper what to do (“Add sugar, oil, soap before you can sell”)

## Data rules (Approach A)

- IndexedDB via Dexie (or the library named in the plan)
- Every business row includes `shop_id`
- Backup export/import JSON is part of v1, not optional
- Warn in UI: clearing browser data deletes the shop books until backup/sync exists

## Verification before you say a phase is done

Run whatever exists of:

- `npm run lint`
- `npm run typecheck` / `tsc --noEmit`
- `npm test` for money math, stock deltas, deni balance, close/expected-cash
- `npm run build`

Add tests for money and stock **before** adding more screens.

Minimum tests for the first vertical slice:

- Sale of 2 items, cash, stock decreases
- Credit sale increases customer balance
- Collection decreases balance
- Void reverses stock and deni
- Close: expected cash matches a known fixture (float + cash sales − draws)

## Git

Standing owner instruction (2026-11-26): after completing and verifying authorized changes, commit and push to `main` so Vercel can deploy. Do not force-push. Exclude unrelated files and secrets.

- Do not commit `node_modules`
- Conventional commits, one phase per commit when possible
- Do not `git push --force` unless the human asks

## When you are stuck

Stop and ask, with options, if:

- Approach is not locked
- A `DECISIONS.md` item is still open and blocks the current phase
- Two docs contradict each other

Do not guess Uganda-specific product behaviour (deni, MoMo, float). It is already in `DOMAIN.md`.

## Cloud database and testing

Use hosted Neon PostgreSQL for server data in production and development. Do not use Docker or locally hosted PostgreSQL for this project, including tests. Run database-backed tests against a dedicated non-production Neon project or branch containing synthetic fixtures, using a separate connection string. Verify the target before running schema changes or fixtures. If a test target is unavailable, run the database-free checks and report database acceptance as pending.

Keep the existing browser IndexedDB store for offline sales and queued sync. It is part of the till, not a local PostgreSQL server.
