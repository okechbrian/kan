# HANDOFF — current verified state

**Active execution rule (D54, 2026-11-26):** Follow the sequential plan in `IMPLEMENTATION_PLAN.md`. Step 01 is an accepted documented baseline; authenticated reference details remain deferred and unverified. Step 03 is verified deployed. D56 (2026-11-28): defer Step 04 live Resend acceptance; keep it incomplete. Step 05 is verified deployed at 9e1adf3. Step 06 is verified deployed at da8b89a. Step 07 is verified deployed at 541f757. Step 08 physical two-device offline sync acceptance is active, one step at a time; Resend delivery remains deferred. Full Konna parity, one step at a time, and all Uganda/offline safeguards remain required.
**Date:** 2026-11-30
**Project:** Kan (SME Management System)
**Current work:** Step 08 physical two-device acceptance, authorized by the owner’s next instruction. Resend live acceptance remains deferred.

## Step 08 — active physical two-device offline sync acceptance

K08.01 safe test-device/branch setup; K08.02 offline concurrent cash/credit sales and negative-stock warning; K08.03 reconnect/conflict/lost-response replay with durable IDs; K08.04 cross-device stock/deni/void/close convergence; K08.05 cached PIN reset/disable propagation and retained pending work; K08.06 reconciled physical-device evidence. Existing server-token integration plus mocked single-browser workflows are useful preflight, not physical evidence. No Step 09 recovery/field-day build is authorized.

Step 07 final checkpoint: 541f757 is Vercel READY with assigned production alias, CI 46353653353 succeeded (262 tests, 260 renders and all browser workflows), acceptance/branches and acceptance/live-sync succeeded. Deployed overview 2 tests and sync 2 tests passed with fixture cleanup. Resend remains deferred.

Current gap: the old two-token test submitted sequentially and used one database connection. Strengthen it to launch two actual concurrent HTTP/direct-route pushes with a two-connection pool, retry only one transient response with identical persisted mutation IDs, compare both snapshots, and permit stock below zero. A new regression already reproduced Prisma P2034 being incorrectly categorized as generic 409 rather than a retryable 503 (no acknowledgement). Affected files: sync error classification, concurrency integration/regression tests, acceptance runbook and docs. No schema or new feature release.

The pairing preflight also found legacy join accepting an offline PIN verifier and legacy code rotation trusting device credentials. Both endpoints are retired with private/no-store 410 responses; Setup now routes joining through the existing owner workspace and Connect till flow. The old partial snapshot importer is removed rather than risking overwriting existing books. No existing pairing credentials/books are deleted. Unit regressions failed before retirement and passed afterward; live fixture checks must confirm valid cached verifiers cannot mint devices or rotate codes.

Acceptance fixture and physical record are in STEP08_DEVICE_ACCEPTANCE.md. Physical completion requires two independent devices including a phone, clean test browser profiles and an isolated test branch. The owner confirmed two test devices are available. The selected pair is the owner’s Android phone and this PC; USB inspection is authorized. The owner has been asked to enable USB debugging, approve this PC and open Chrome. ADB now reports one authorized TECNO CG7 running Android 11 with Chrome 158.0.8127.44. Initial inspection found no existing Kan books or owner session on the phone. Physical setup and commerce phases have now passed on the Android phone plus a separate persistent Chrome profile on this Windows PC; access/isolation/cleanup remain pending. Automated/preflight progress may be committed and deployed, but Step 08 stays incomplete until that record is populated and reconciled; do not claim physical sign-off or advance to Step 09.

Step 08 preflight evidence in progress: the strengthened Neon suite passed (2 tests, 118 seconds), triggering a real P2034 during concurrent pushes and retrying the exact same IDs. Stock reached -1, then credit/collection/void/close reconciled to customer credit -2,000 and cash 67,000. The final suite including valid-verifier retirement checks also passed (2 tests, 124 seconds), with real P2034 retry and fixture cleanup. The final standard checks passed (265 default tests, 15 opt-in skipped; lint, production build and standalone typecheck). Updated secure-pairing entry/atomic pairing/offline PIN/sale browser checks passed at 360/1440px, and the existing offline cash/expense/close browser workflow passed. Phone/desktop setup screenshots were inspected. The final render sweep passed 260 cases without HTTP/JS/overflow failures. Deployment/live HTTP and physical-device gates remain pending.

Physical evidence in progress: the phone's actual Wi-Fi and mobile data were disabled/restored through its authorized USB connection. Its cash receipt survived offline reload; the PC sold concurrently. A controlled response-drop on the phone committed server writes while retaining its queued IDs, then replayed once. Native ledgers on both devices matched exactly: 2 cash sales/15,000; stock -1; credit 5,000 → collection 3,000 → owner void -2,000; final 2 completed/1 voided; stock -1. Both attendant shifts closed and converged at 62,000 and 5,000, zero variance, cloud overview reconciled. Tests used only the isolated fixture in a private TEMP manifest, never merchant data. One aborted Android navigation was retried without repeating business mutations. A closed-shift owner navigation gap was found; adding More tools to the shift-open screen allows existing owner staff administration without opening another shift. Access/isolation and cleanup evidence will complete the record.

## Step 07 — active owner branch overview

K07.01 owner-session/tenant-only read API; K07.02 Uganda-day per-branch and combined completed-sale/tender totals from one repeatable-read snapshot; K07.03 all-branches/one-branch selection with loading, failure and empty states; K07.04 separate cloud view selection from fixed local till/device identity; K07.05 unit, browser, real Neon and deployed acceptance. Scope is the basic owner branch view, not the full Step 42 dashboard or Step 08 field sync drill. Existing stack, no schema migration, provider setup or additional release. Affected files: overview API/service/types/UI, workspace/navigation links, legacy branch-switch entry, tests, CI and docs.

Step 06 final checkpoint da8b89a: CI 46344424735 succeeded (254 tests, 260 renders and all browsers), matching Vercel production READY/alias assigned, acceptance/staff and acceptance/live-sync succeeded after deployed HTTP lifecycle and money/sync tests with cleanup. Resend live delivery remains deferred.

Step 07 acceptance: owner A can view A1/A2 and exact combined totals including zero-sales branches; owner B, inactive branches and staff cannot leak into the result. Completed sales only; split tenders do not duplicate revenue; day boundaries use Africa/Kampala (UTC+3). Screen labels cloud-only totals and fetch time, never implies offline unsent books are included. Selection does not write to IndexedDB/session/device token or import another branch's books. Existing offline till stays usable. Local verification: 262 default tests passed (15 opt-in skipped), production build (106 pages), lint and standalone typecheck passed, including the final client fetch/access follow-up. The final direct-route Neon overview suite passed (2 tests, 137 seconds), covering exact Uganda-day boundaries, split tenders, void/foreign/inactive exclusion, zero-sales branch, combined/selected scope, manager/staff denial, invalid/expired/revoked/inactive sessions and unchanged device/stock. Both generated businesses were absent after cleanup, with no cleanup manifests left. Setup initially omitted required tender metadata and rolled back; a repeated setup later exceeded its 45-second fixture transaction. Batching fixture inserts reduced round trips without changing application transaction limits. Browser selectors were tightened to target sales separately from equal credit amounts and to exclude Next's route-announcer alert.

Built Chrome overview checks passed at 360/390/1440px: exact selected/combined totals, error/retry/signed-out/forbidden/empty states, owner-only native access and unchanged local books/session/device credentials/outbox. Phone/desktop full-page screenshots were inspected. Existing offline cash sale/expense/close, onboarding, recovery, pairing and staff browsers passed; no external email was sent. Legacy `/shops` now opens this read-only account view; cloud branch settings retain branch creation, and all existing local books remain intact. The first render sweep exposed an unconsumed unauthorized response remaining pending in Chrome despite the sign-in panel being visible. The follow-up consumes API error bodies and bounds the request, and revalidates on focus/visibility/session changes to clear an old owner snapshot. The final standard checks passed again (262 tests, lint, 106-page production build and standalone typecheck). A real unmocked signed-out browser request now reaches network idle with the correct sign-in state. Final rebuilt overview browser checks passed at 360/390/1440px, including clearing the prior snapshot on focus after session expiry, and the complete render sweep passed 260 cases with no HTTP/JS/overflow failures.

Post-push exit: this commit must have green CI (260 render cases plus all browser workflows), matching Vercel READY/production alias, and scoped real HTTP overview and money/sync suites with fixture cleanup. `acceptance/branches` records success only after these gates pass. Then Step 07 is verified deployed and Step 08 multi-device sync acceptance is next; do not build Step 08 in this change. Physical phones/field-day acceptance and Resend live delivery remain incomplete.

## Step 06 — active staff permissions and lifecycle

K06.01 shared owner/manager/attendant grants; K06.02 correct branch/business PIN-user creation; K06.03 owner-only edit/disable/reset with PIN uniqueness and stale-write protection; K06.04 authoritative server actor/PIN checks and persistent attempt limits; K06.05 cached offline unlock, reset/disable propagation and retained pending work; K06.06 tenant/role/browser/Neon/deployed acceptance. Step 05 is verified deployed at 9e1adf3: Vercel READY, CI 46292055165 and acceptance/live-sync passed, with production fixture cleanup.

Implementation policy follows existing platform grants: owners administer staff/settings/billing and alone void/draw/expense; branch managers manage stock/products/customers and branch reports; attendants sell, collect deni and see their own shift. Both employees are branch-bound PIN users with no email. Paired-till staff changes require an online authoritative owner-PIN request (quota, audit and optimistic version check); offline cash/credit sales and cached PIN unlock remain available. Standalone tills can manage local PIN users offline. Device credentials permit scoped book replication; write requests additionally verify the acting user's current PIN and role. The PIN stays in memory, never in storage/outbox/backup. A reload requires PIN unlock before upload. Offline disable/reset takes effect on another till at its next successful refresh; the server denies disabled/wrong-PIN writes immediately. Rejected pending work is retained for owner review, never deleted or silently acknowledged.

Affected files: native staff policy/service/API, session/PIN/sync proof, staff UI, manager gates, server sync authorization, tests and docs. Existing Next/Prisma/Dexie stack; no schema migration, new signing key, email provider or Step 07 build required. Acceptance includes wrong tenant/PIN/role denial, no self-promotion/owner disable, stale update rejection, exact staff quota boundary, reset old-PIN denial, cached offline sale, transaction rollback and no credential persistence.

Step 06 local verification: lint, 254 default tests (13 opt-in skipped), production build (106 pages), and standalone typecheck passed. The final real Neon staff lifecycle suite passed (1 aggregate test, 164 seconds), including legacy-email account retirement/session revocation, concurrent duplicate creation and final-slot quota racing, PIN reset/disable/re-enable, stale writes, tenant/role denial, persistent five-attempt lockout, manager receiving, attendant sale/replay, disguised stock rollback and owner close of a disabled attendant's shift. Cleanup asserted that both generated businesses were absent. The final real Neon money/sync suite also passed (2 tests, 106 seconds), including the expected injected P2028 rollback, exact replay/isolation and credit/collection/void/close reconciliation with fixture cleanup. Built Chrome checks passed at 360/1440px for staff permissions, offline attendant sale, manager reports/stock, owner-only admin, reset/disable and failed paired-change preservation. Existing offline cash/expense/close, onboarding, recovery and pairing browser checks passed; 65 routes at four widths (260 render cases) passed without HTTP/JS/overflow failures. External email sent: false.

Earlier expanded integration runs encountered an intermittent 503 and an aggregate timeout. A subsequent run was interrupted by a long host pause; its cleanup transaction timed out. Only its manifest-scoped fixture businesses were manually removed, and absence was verified before the successful rerun. These failures are not counted as passes. Server database URLs now default to bounded connection/pool/query waits while preserving explicit URL settings; the serializable transaction execution limit remains 45 seconds. Prisma's existing PostgreSQL connector supports `socket_timeout` ([official connector reference](https://docs.prisma.io/docs/orm/v6/overview/databases/postgresql)); no Prisma upgrade or schema migration was made. Tests retry at most one 503 with exactly the same IDs/body and never retry authorization/conflict responses.

Deployment checkpoint: implementation 99fc783 is Vercel READY with production alias assigned. Deployed HTTP staff acceptance passed (1 aggregate test, 44 seconds) and money/sync passed (2 tests, 29 seconds); fixtures were removed. CI 46343564696 passed standard checks and 260 renders but caught a test-file encoding error in the new staff browser assertions (a corrupted separator expected instead of the correctly rendered middle dot). The follow-up uses ASCII Unicode escapes in those assertions; application behavior is unchanged. Require the follow-up CI and matching deployment before final sign-off.

Post-push exit: require this implementation commit's green GitHub CI (including 260 render cases and all browser workflows), Vercel READY with matching main SHA and assigned production alias, and live deployed HTTP staff plus money/sync acceptance with scoped fixture cleanup. The `acceptance/staff` commit status is set to success only after those gates pass. Then Step 06 is verified deployed and Step 07 owner branch overview is next; do not build Step 07 in this change. Resend live delivery and physical shop/device acceptance remain incomplete.

## Step 05 sync follow-up — verified locally; final deployment gates (2026-11-29)

Inventory K05.05.a: restrict credit projection work to customers actually changed by the batch; K05.05.b: prove a 503 after writes rolls back sale, stock, deni and balance, with no acknowledgement; K05.05.c: retry the same persisted mutation IDs without duplicating a credit sale, then reconcile collection, void and cash close through a second device token. Affected files: server-sync helper and sync regression/integration tests; existing Prisma, Neon and Dexie only. No schema migration, increased runtime transaction timeout, Resend setup or Step 06 feature is authorized by this follow-up.

Diagnosis: an isolated unmodified run passed on 2026-11-29 (2 tests, 105.5 seconds), so the prior 503/timeouts are intermittent, not a consistently failing money assertion. A read-only connection probe connected in 1,993 ms and three queries took 530/257/288 ms; database activity showed no lock wait at that sample. Sequential roundtrips accumulate on this cross-region connection. Every successful batch previously grouped all shop credit and reset every customer, then issued an update per nonzero balance. Now cash/catalogue-only batches do no balance work; customer/deni changes derive only affected customers from their complete ledger, preserving zero totals and idempotent replay. The existing 45-second serializable transaction limit remains unchanged.

Initial follow-up evidence: two new unit tests failed before the fix and passed after it; the updated isolated Neon sync suite passed (2 tests, 94 seconds), with successful request times 4.4–9.6 seconds. These timings describe this run, not an availability guarantee. The final direct-route Neon suite also passed (2 tests, 117.5 seconds): injected P2028 after customer balance write returned 503 with no acknowledgement; SQL assertions confirmed no sale, stock movement, deni entry or balance change survived; retry and duplicate replay persisted exactly once. Credit 5,000 → collection 3,000 → void -2,000 reconciled; stock returned to 17 and expected cash to 67,000. All generated businesses were removed by cleanup assertions. This fixture exercises two scoped tokens, not physical phones. The full default suite passed 239 tests (12 opt-in skipped). Lint, production build (105 pages), and standalone typecheck passed. A test-only Map iterator was adjusted for the existing ES5 TypeScript target; the focused tests were rerun. Built-browser checks passed: offline cash sale/expense/close (stock 18, expected cash 57,000, variance zero, attendant/foreign-shop denial) and branch connection at 360/1440px (lost-response stable-device retry, preserved cloud IDs, offline PIN and sale). Browser transport is mocked and creates no cloud records. Final CI render/deployment/live HTTP acceptance is recorded by this commit’s checks. Prior commit b20a444 is Vercel READY and CI 46152223473 passed all gates, including 256 render cases and branch/offline/browser checks.

Post-push exit: require this commit’s green GitHub CI, Vercel READY with matching main SHA and assigned production alias, and the live HTTP sync suite (same scoped fixtures, actual deployed endpoint, cleanup verified). `acceptance/live-sync` on the implementation commit records success only after that HTTP run passes. Once these gates are green, Step 05 is verified deployed and Step 06 is the next authorized step on the owner’s next instruction; do not build it in this change. Do not claim the physical-device/field gates of Steps 08–09 or actual Resend delivery.

Click-through: sign in → workspace → Connect till on an existing branch → choose/verify owner PIN → unlock → open till → sell offline → reconnect. A different existing local till or unsent work must be kept; use an empty browser profile rather than replacing those books. A transient cloud error leaves local credit/stock/outbox intact for automatic backoff or Sync now retry.

## Historical Step 05 checkpoint — 2026-11-28 (superseded by follow-up above)

K05.01 owner-session/tenant authorization; K05.02 owner PIN setup/verification; K05.03 idempotent branch-bound device issuance; K05.04 atomic snapshot/credential installation without echoing cloud rows to outbox; K05.05 offline unlock and sync roundtrip. Acceptance: registered cloud business/shop IDs stay unchanged, wrong tenant/PIN/device binding fails, retries create no duplicate business/shop/device, existing books/unsent work are preserved, paired till works offline. Affected files: pairing API/service, local install helper, workspace connection screen/links, PIN branch selection, tests. Dependencies: existing Neon, account session, Dexie and sync v2; no Resend or schema migration required.

Step 05 implementation: existing cloud business/branch IDs are retained. Only the native PIN owner and scoped device are created when missing; retries reuse the device/token. Local import validates tenant/parent IDs and integer money, commits snapshot and credentials atomically without outbox echo, derives ledger balances and resumes interrupted activation. Other-branch books and unsent changes are preserved and block import. Owner PIN selects the device-bound branch. No schema migration or Resend dependency.

Checks so far: lint, typecheck, production build (105 pages), 236 default tests passed (12 opt-in skipped). Seven new tests cover rollback, interrupted activation, isolation and no outbox echo. Isolated Neon pairing passed with fixture cleanup, including idempotency, wrong PIN/tenant/device denials, second branch and authenticated protocol-v2 pull. The initial run exceeded the 45-second transaction limit; empty sales now skip two unnecessary queries, and the final run passed with the same limit. Headless Chrome at 360/1440px passed lost-response retry with a stable device ID, cloud ID preservation, offline PIN unlock and cash sale. Browser transport is mocked; Neon tests exercise real transactions separately. Existing offline till cash/expense/close/access checks passed. Physical two-device and seven shop-day acceptance remain Steps 08–09. Step 06 has not started; Resend live acceptance stays deferred.

Additional Step 05 regression results: onboarding transport-failure and recovery UI checks passed at 360/1440px; no real email was sent. Final default suite, lint, production build and typecheck passed after expanding snapshot integer checks to tendered cash/change/balance. Supplemental Neon sync was not green: first run passed duplicate replay/isolation but the credit flow returned 503; isolated rerun again passed replay/isolation, then credit/collection/void/close exceeded 180 seconds and cleanup exceeded its hook timeout. This is an outstanding live sync reliability/acceptance gap, not a completed physical two-device check. The generated manifest scopes manual cleanup to those fixture IDs; manual cleanup completed and verified that both generated businesses were absent. Keep Step 05 active until this cloud regression is resolved; do not advance to Step 06.

## Step 04 — implemented; live-delivery sign-off blocked

K04.01 Resend delivery with durable private queue and idempotent retries; K04.02 trusted reset links and generic public responses; K04.03 atomic single-use/expiry/password/session revocation; K04.04 safe recovery UI; K04.05 real provider/inbox acceptance. Affected files: platform service/store, reset routes/pages, Resend adapter, tests and env documentation. No schema change or non-recovery notification feature is planned. Acceptance: actual controlled inbox receives mail; token expires, works once under concurrent redemption, revokes prior sessions, and never appears in public API responses/logs. Missing Resend credentials/sender/inbox block live delivery sign-off, not independent implementation.

Step 03 post-push evidence: 672ab2c is READY/production on Vercel; CI run 45831098728 passed including 215 tests, 252 render cases, offline till and onboarding transport-failure tests. Production live onboarding passed at 360/1440px and fixtures were removed. This supersedes its locally-verified-only heading below.

Step 04 implementation notes: reset token creation, prior-token invalidation, private email queue and audit commit together. Redemption conditionally consumes one unexpired token, changes the password, invalidates other tokens, erases pending private links, revokes all sessions and audits within one serializable transaction. Unknown/expired tokens are rejected before password hashing. Per-account cooldown is one minute with at most five new tokens per hour; retries of a pending/failed request reuse its queue ID. The global unconfigured endpoint returns 503 for every valid email, without looking up the account.

Delivery: a Vercel `waitUntil` task sends only validated password-reset notifications through the fixed HTTPS Resend API; two bounded attempts share the notification's idempotency key. Provider errors are stored as safe codes; failures stay retryable through another reset request. Used/expired/foreign-recipient links are canceled, and sent/canceled queue bodies are erased. `sent` means accepted by Resend, not proof of inbox delivery. There is no recurring cron worker; a failed background task is resumed by a later recovery request. Other notification types are not sent by this worker.

Operational setup: add server-only `RESEND_API_KEY`, `EMAIL_FROM` using a sender verified in Resend, and HTTPS `NEXT_PUBLIC_SITE_URL` to kan-sme production; redeploy after env changes. Disable click/open tracking on the reset sender domain. Do not paste or commit keys. Use a controlled, disposable test account/inbox for live sign-off; do not reset a real merchant password to test. Verify provider acceptance, actual inbox receipt, expiry/reuse rejection and old-session denial before declaring Step 04 complete. `passwordRecovery` on `/api/health` reports configuration presence only.

Provider references: [Resend send API](https://resend.com/docs/api-reference/emails/send-email), [idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys), [verified domains and tracking](https://resend.com/docs/dashboard/domains/introduction), [Vercel waitUntil for Next.js below 15.1](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package). No stack/framework migration or database schema migration is required.

Step 04 verification before commit:
- Lint, default tests (229 passed; 11 opt-in tests skipped), production build and standalone typecheck after build: passed.
- `KAN_RECOVERY_INTEGRATION=1 npx vitest run __tests__/account-recovery.integration.test.ts`: 5 passed on Neon, covering supersession/throttling, concurrent single use, session revocation, expiry/hour cap, and rollback of password/queue failures. Generated tenants were removed by cleanup assertions. Initial runs encountered database startup/connectivity failures; the final run passed after explicit integration connection deadlines and the platform's transaction-start allowance was increased to ten seconds. Transaction execution remains bounded at thirty seconds.
- Fourteen default mocked-provider/privacy tests passed; these do not establish actual Resend acceptance or inbox receipt.
- Recovery UI browser checks at 360/1440px passed: token hidden and stripped from URL, no-referrer metadata, global unavailable state, transient/expired errors and success/sign-in state. External email sent: false.
- Onboarding transport-failure browser checks and offline cash-sale/expense/close/access workflow passed. Render gate: 63 routes x four widths = 252 cases passed without HTTP/JS/overflow failures.
- Built API: health 200 with passwordRecovery=not_configured, valid recovery request 503 recovery_unavailable, malformed reset token 400 invalid_reset_token. No public tokens or notification IDs returned.

Current blocker: production has neither RESEND_API_KEY nor EMAIL_FROM, and no controlled test inbox has been supplied. The code checkpoint may be committed/deployed with honest 503 behavior; Step 04 is not complete and D56 records the explicit owner reorder to Step 05 while delivery acceptance remains deferred. Post-push CI and deployment evidence belong to the commit's checks. No actual email was sent in this implementation run.

## Step 03 — owner registration and onboarding, verified deployed

K03.01 validated owner credentials/business/first branch; K03.02 atomic tenant creation; K03.03 retry/resume after interruption; K03.04 authenticated cloud workspace landing; K03.05 two-owner isolation and session lifecycle. Acceptance: two independent owners see only their own business/branch; simultaneous or lost-response retry creates one business/account/branch/subscription; failed transaction leaves no partial records; signup/login reach a usable workspace without a local PIN. Existing till remains independent until Step 05. Affected files: platform service/store/validation and routes, AuthForms, cloud workspace page, OwnerBoundary allowlist, regression/integration/browser checks. Dependencies: existing Neon schema/session cookie; no new provider, schema migration or specialist feature required.

Implementation: signup validates strings and atomically commits business, owner, first branch, subscription, audit and session in a serializable transaction. Same verified credentials resume matching registration, including legacy owners with a missing branch/subscription; unique-email/serialization conflicts retry without orphan businesses. The form restores non-password details within the same tab and prevents duplicate submission. Passwords and raw session tokens are never saved in draft storage. Signup and sign-in land at `/app/workspace`, which shows the authenticated cloud business/branches without unlocking local books; sign-out revokes the server session. Existing signed-in users reopening signup return to their workspace. Workspace/session responses are private/no-store. The landing request omits unused billing/quota queries; transient database failures show retryable errors.

Verification before commit:
- `npm run lint`, `npm test` (215 passed; 6 opt-in tests skipped), `npm run build` (103 static pages), and standalone `npm run typecheck` after build: passed.
- `KAN_ONBOARDING_INTEGRATION=1 npx vitest run __tests__/owner-onboarding.integration.test.ts`: 4 passed against Neon; transaction failure rollback, concurrent retries, legacy resume, two-owner isolation, sign-in/out, HttpOnly cookie and non-cached workspace. Cleanup assertions removed generated tenants/accounts.
- `KAN_SYNC_INTEGRATION=1 npx vitest run __tests__/audit-sync.integration.test.ts`: 2 passed on isolated rerun. An earlier run during concurrent cloud traffic timed out with P2028 and failed dependent cash assertions; it was not treated as a pass. No sync runtime code changed.
- `python scripts/check-onboarding.py --base http://localhost:3111`: passed at 360/1440px, including a deliberately lost signup response, draft reload and password exclusion.
- Same command with `--live`: passed with actual Neon-backed registration, workspace, logout and login at both widths. Generated fixtures removed. A prior workspace-load failure prompted the summary-query optimization; final live run passed. Test-only cleanup timeout accommodates slow cross-region connections.
- Render gate: 63 routes x 4 widths = 252 cases passed, including the new workspace; no HTTP/JS/overflow failures. Phone and desktop screenshots inspected.
- Offline till workflow: passed; stock 20 to 18, expected cash UGX 57,000, variance 0, attendant/foreign-shop access denied.

Click-through: open `/app/signup`, enter business, first shop, owner email and password, submit, then inspect `/app/workspace`. Refresh/reopen signup to resume; use Sign out then sign in again. This creates a cloud workspace only. Till pairing stays Step 05; real recovery email stays Step 04. No schema migration, payment provider, local till ledger or new vertical was added.

Post-push acceptance: confirm CI for this commit (includes render/offline/onboarding browser checks), Vercel READY with matching Git SHA, and live onboarding/health. Deployment evidence is available in the commit's GitHub/Vercel checks; a push alone is not sign-off. No Step 04 work is authorized by this implementation.

## Step 01 — accepted baseline; reference verification deferred

K01–K56 in KONNA_PARITY_PLAN.md map delivery groups to code, gaps, dependencies and fixtures. They are not individual tool counts. D54 records owner approval to proceed despite browser failures. Authenticated onboarding was inspected: 30 category entries, optional image, business/phone fields and required branch details. No test business was submitted. Authenticated dashboard and tutorials remain unverified. Expand atomic IDs before each feature build and resolve reference unknowns before K56 sign-off.

Purchases, production, booking payments and warehouse accounting remain partial; existing badges do not prove complete workflows. Prior lint, 212 tests, build and typecheck passed at 1772e98; opt-in Neon and browser evidence below were not rerun for these documentation changes.

## Step 02 — verified production baseline

Inventory K02. Gap: production alias served commit 4bef800, while main is 1772e98 with audited security/sync fixes. Vercel project had no Git link, so pushes did not trigger deployments. Connected existing kan-sme project to okechbrian/kan using Vercel CLI; no new project or credentials created.

Acceptance: production metadata identifies main SHA, CI passes, health and critical negative checks pass, and rollback instructions name an appropriate audited target. Affected files: governance docs and this handoff; deployment metadata is external. Dependencies: existing GitHub/Vercel access and production configuration. Do not begin Step 03 until this baseline is verified.


Production evidence (2026-11-26): Vercel deployment `dpl_Fg8GkX8hJeQ1ngNbhdCcKjjjahim`, `https://kan-5te9zqy66-okechbrian-5599s-projects.vercel.app`, READY and aliased to `https://kan-sme.vercel.app`, reports Git SHA `fe0a561644b0080147dc6359e2388493ff5ac848`. Project metadata confirms GitHub `okechbrian/kan`, production branch `main`. This SHA includes the audited security/sync fixes from bc68fa6. Later documentation-only pushes supersede this baseline SHA without changing application code.

Production checks: `/` 200; `/api/health` 200; database environment configured (not a database connectivity test); workspace GET and sync POST without credentials 401; store order POST 503 `ordering_not_available`; unsigned/unconfigured payment callback 503 `gateway_not_configured`; malformed password-reset request 400 without token. Payments and AI are not configured. No merchant or transaction records were created. Authenticated production onboarding and physical device acceptance remain later work.

Rollback procedure (documented, not executed): inspect the candidate SHA and READY state with `vercel inspect <deployment> --scope okechbrian-5599s-projects`; run `vercel rollback <deployment> --scope okechbrian-5599s-projects --yes`, then repeat health/access checks and verify alias metadata. The first known audited target is the deployment above; older 4bef800/3f773d5 deployments must not be selected because they predate the audit fixes. If this target is itself defective, revert the specific application commit on main and let Git deploy the reviewed fix. A deployment rollback does not restore the database; coordinate any data/migration recovery separately. No rollback drill or database restore was performed here.

CI evidence: [run for fe0a561](https://github.com/okechbrian/kan/actions/runs/45824365677) completed successfully: lint, typecheck, tests, build and the phone/desktop browser plus offline till gate all passed. A fresh reserved-domain missing-account recovery request returned 200 `{ok:true}` without a token; no existing-account email was requested. Documentation changes pass `git diff --check`. Runtime files were unchanged in this step.

## Status

The previous “all Phases 0–7 complete” and live sync sign-off statements are withdrawn. They were inconsistent with the locked plan and unsupported by the implementation audited on 2026-11-26. Historical R0–R11 / parity plans describe intended scope, not proof of delivery.

Implemented remediation:

- Password reset returns the same generic response for existing/missing accounts; reset links are placed only in the private notification queue. No usable token is returned to an unauthenticated caller. A delivery worker/provider is still required to send queued email.
- Sync protocol v2 has an explicit table allowlist and validates tenant IDs, existing row ownership and parent references. Devices, businesses and accounts cannot be written through sync.
- Server pushes use one serializable database transaction and acknowledge specific mutation IDs only after commit. Client errors keep entries pending; retries are idempotent.
- Ledger/outbox writes are atomic in IndexedDB. Sequence numbers and transaction groups preserve write order; bounded pushes allow a backlog of ordinary sale transactions to drain. Stock and deni projections are not synced as catalogue changes.
- Pulls use full, consistent shop snapshots. This avoids cursor races and missed updates to old sales/shifts; it is a deliberate small-shop bandwidth tradeoff. Client pulls are atomic and preserve unsent edits.
- Sales validate the open shift, active user, shop, products and credit customer inside the transaction. Collections cannot race into overcollection; voids reverse every credit tender and cannot double-reverse stock on concurrent requests. The cloud rejects a second device's distinct void reversal.
- Cash expenses post once to both the expense journal and till cash movements; MoMo expenses do not reduce cash. Closing is transactional.
- Local dashboard books require an active owner PIN and use the selected shop. Browser role flags alone do not grant access. Cloud account/session routes continue to enforce their server permissions independently.
- Backup v2 exports every business table and validates imports before clearing books. It supports v1 input, clears newer tables when absent from legacy input, excludes device tokens, and clears cloud identity on restore. Restore outbox entries are regrouped by sale so a large backup can drain in bounded pushes without splitting a sale. Re-pair after restore.
- Online storefronts are explicitly owner-only local previews. The live order API returns 503 with no order ID; public ordering remains Coming soon. It cannot fabricate a successful order or accept attacker-supplied prices.
- Render verification is included in CI, covering phone and desktop widths.

## Verification

- `npm run lint`: passed.
- `npm test`: 212 passed; the two opt-in cloud tests are skipped in the default suite.
- `KAN_SYNC_INTEGRATION=1 npx vitest run __tests__/audit-sync.integration.test.ts`: 2 passed against the configured Neon Postgres. Two tokens upload distinct sales, replay is idempotent, a second shop stays isolated, credit/collection/void/shift-close roundtrip correctly, and all generated test businesses are removed by cleanup assertions.
- Browser render: 62 routes × 360/375/412/1440px = 248 cases passed with no HTTP, JavaScript or overflow failures.
- `scripts/check-till-workflow.py`: passed against the final build with the network disabled. Two items sold, stock 20 → 18; UGX 3,000 cash expense; expected cash UGX 57,000; close variance 0; attendants denied owner dashboard access even with a forged role flag; owner queries exclude another shop's products.
- `npm run build`: passed.
- `npm run typecheck`: passed.

The live integration test uses generated, isolated business/shop IDs and deletes only those IDs. The initial region/network latency exposed per-request pool creation and repeated inserts; sync now reuses a bounded process pool, prefetches references and uses batched inserts. This was programmatic multi-client verification, not a physical shop field test.

## Operational limits / next sign-off

- Git pushes to main now trigger Vercel production deployment; Step 02 metadata and production checks above supersede the earlier deployment-unknown state.
- Programmatic Neon multi-client integration passed. A physical two-device offline → online shop test remains required before field sign-off.
- Step 04 adds the Resend background delivery path; credentials, verified sender and an actual controlled-inbox test are still required. A queued or provider-accepted email is not proof of inbox receipt.
- Public online ordering, native installers, bank/crypto services and a configured AI provider remain outside this remediation.
- Extended local workflow books (purchases/suppliers, bookings, production, reserved/store orders and transfer previews) are backed up but do not have a complete cloud workflow. Do not describe them as synced operational releases.
- Do not add new screens/releases until the remediation is reviewed and the remaining deployment/field checks are complete.

## Run

```text
npm run lint
npm run typecheck
npm test
npm run build
python -m pip install -r scripts/requirements-browser.txt
node node_modules/next/dist/bin/next start -p 3100
# In another terminal while the server runs:
npm run check:render
python scripts/check-till-workflow.py --base http://localhost:3100
```

Browser checks use local Chrome, or the executable supplied in `CHROME_PATH`. The opt-in cloud suite reads `.env.local`, creates only generated `audit-*` fixtures, and asserts that its cleanup removed them.

## MVP readiness assessment — 2026-11-26

The original full platform plan has 14 workstreams (WS-0 through WS-13), including governance, and 12 releases (R0–R11). It does not define an exact count of individual tools. For a grocery-shop MVP, use the following 12 operational groups; this is an assessment grouping, not a claim that the whole platform is complete.

| MVP tool group | Current assessment |
|---|---|
| PIN unlock and owner/attendant roles | Working within the local till |
| Product catalogue and prices | Working |
| Offline counter sales and receipts | Working |
| Cash, manually confirmed MoMo and split payments | Working; no automated collection gateway |
| Customers, deni and collections | Working |
| Receiving and stock adjustments | Working; advanced batch dispensing/warehouse workflows are not included |
| Owner draws and expenses | Working |
| Till close and variance | Working |
| Basic sales, stock, deni and profit-estimate reports | Working locally; scheduled delivery is not included |
| JSON backup and restore | Working |
| Cloud sync and recovery | Implemented; isolated Neon multi-client tests pass; physical two-device field verification and recovery drills remain |
| Owner workspace / branch onboarding | Owner registration/cloud workspace verified in Step 03; cloud-branch to local till pairing remains Step 05, so the combined group remains partial |

Count: 10 working bounded MVP tools, 2 groups still needing completion/operational sign-off. None of these counts is a production-readiness certification.

Full-platform gaps beyond this MVP: public storefront/checkout/delivery/reviews; automated MoMo/card payments and reconciliation/refunds; purchasing tied atomically to stock/payables; completed warehouse transfers; CRM/loyalty; operational bookings/deposits and production/BOM stock accounting; live channel connectors/directory; scheduled notifications/reports and email delivery; enforceable billing/subscription lifecycle; native clients and real hardware integration; specialist vertical workflows; configured AI and licensed banking/crypto partners; monitoring, disaster recovery and a real-shop field test. Existing forms, schemas, helper functions and preview screens do not make these completed tools.

Owner's standing Git preference: commit verified changes and push to main for Vercel deployment. A successful push is not proof that a deployment succeeded.

## Owner scope correction — D52

All Konna tools remain required for Kan. The 12-tool grocery assessment above is an interim readiness view, not the agreed finish line. Full parity must be measured feature by feature against KAN_SCOPE.md and KONNA_PARITY_PLAN.md, with end-to-end evidence and honest partner dependencies. Public reference pages were rechecked on 2026-11-26; authenticated dashboard coverage is not newly verified by that recheck.

Step 06 compatibility: owner-only staff management lists older non-owner email logins and can disable them, revoking sessions and freeing their quota slot; owner accounts are protected. Paired access rows always refresh from the authoritative server even if an older client queued a differing user edit. That old intent stays in the outbox without acknowledgement, rather than reviving access. Switching users in another tab discards the old in-memory proof and refreshes native till views.
