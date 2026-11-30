# Step 08: physical two-device offline sync

Status: **physical Android/PC drill passed, 2026-11-30**. This used the actual
Android phone and an independent native Chrome profile on the physical PC.
Automated tokens or desktop viewport emulation alone do not satisfy this gate.
Step 09 and the seven-shop-day checkpoint remain separate.

## Preparation

Use two independent physical devices, including a phone, with separate test
browser profiles on the same deployed Kan version. Record the actual models,
OS/browser versions and which device is the phone. If only desktop emulation is
available, leave physical acceptance incomplete.

Use a disposable test workspace and branch. Never clear an existing shop's
browser data or restore over its books. Use the existing cloud signup/workspace
and Connect till flow on each device; verify that both connect to the **same
branch ID** and have different device IDs. Do not use the legacy hash-based join
endpoint or create a second disconnected business. Respect branch/staff quotas.
Keep passwords, PINs, device tokens and session cookies out of this record.

As owner, create two branch attendants with distinct PINs, Test A and Test B.
Neither needs email. Add one fast-mover product, **Sync test sugar**, selling for
UGX 5,000, buying for UGX 4,000, and receive **2 units**. Add **Sync test customer**
with zero deni. Sync and verify both devices see this starting state.
For existing non-disposable books, export an owner backup before any drill.
The automated fixture starts with no merchant books and preserves its isolated
ledger/evidence until reconciliation and scoped cleanup. Backup/restore
acceptance remains Step 09.

Open A's shift as Test A with UGX 50,000 float. Open B's shift as Test B with zero
float. Sync both. Keep the shift IDs distinct and record them below. Warm Sell,
PIN, Deni, More and Close on each device while online; then unlock again before
uploading (PIN proof is intentionally lost on a page reload).

## Run one action at a time

1. Put A offline using the physical device's network controls. Confirm Kan shows
   Offline. A sells **2 units for cash**, UGX 10,000. The receipt must complete
   without a network request being required. A's local stock becomes 0; its
   unsent sale remains present after locking/reopening and unlocking offline.
2. While A stays offline, B sells **1 unit for cash**, UGX 5,000, and syncs.
   Neither device may refuse a sale because the eventual stock is negative.
   Before A reconnects, the cloud includes B's sale but not A's unsent sale.
3. Reconnect A, unlock if prompted and use **Sync** or More → **Sync now**.
   Sync B as well. Both must show exactly two completed sales, total UGX 15,000,
   and stock **-1**. Check the negative-stock warning. Record sale IDs and
   pending counts; do not accept a green network icon alone as evidence.
4. Repeat sync on both, lock/reopen/unlock and sync again. Totals and stock must
   stay unchanged. To claim a physical lost-response/replay test, use a controlled
   interruption on these test profiles and record that a committed request lost
   its acknowledgement, its queued IDs were retained, and the retry persisted
   exactly once. If that interruption was not observed, mark this subcheck
   unverified; the automated duplicate replay is supporting evidence only.
5. On A, sell **1 unit on credit**, UGX 5,000, to Sync test customer. Sync both.
   Customer balance becomes **UGX 5,000** and stock becomes **-2** on both.
6. On A, collect **UGX 2,000 cash** from that customer against A's shift. Sync
   both. Balance becomes **UGX 3,000**; this collection is not another sale.
7. Unlock as owner on A. Void that credit sale with a reason through sales
   history. Sync both and repeat sync. Exactly one void reversal returns one
   unit: stock becomes **-1**. Customer balance becomes **UGX -2,000** because
   the cash collection already occurred. Do not silently erase that credit or
   enter a second collection. Cash sales remain UGX 15,000; recorded sales are
   two completed and one voided.
8. Close A's recorded shift with counted cash **UGX 62,000** and B's with
   **UGX 5,000**. Unlock as Test A on A and Test B on B before closing, so each closes its
   own shift rather than whichever owner-visible shift happens to be first. A: 50,000 float + 10,000 cash sales + 2,000 collection.
   B: 0 float + 5,000 cash sales. Both variances must be zero; combined expected
   cash is **UGX 67,000**. Refresh/reopen the other device and verify both closed
   states and amounts converge. MoMo and credit are not counted as cash.
9. In a separate no-sale subcheck, take B offline. Owner resets Test B's PIN
   online on A. The cached old PIN can still unlock disconnected B; that is
   expected. Reconnect/refresh B: old PIN must fail and the new PIN must unlock.
   Then disable Test B on A. B must lose access after refresh, and server writes
   with the old/disabled proof must receive no acknowledgement. If testing with
   pending work, retain its backup and IDs for owner review; never delete it to
   make sync appear successful. Record disable/reactivation with a different
   new PIN separately. Never use production merchant credentials for this test.
10. Check another test business/branch remains isolated. Owner branch selection
    must leave both till bindings unchanged. Compare local stock/deni/close with
    an authorized cloud read, including exact row/ID counts. Stop on any mismatch.

## Evidence record

| Check | Required recorded result | Actual |
|---|---|---|
| Deployment | Main SHA, production URL, date/time in Uganda | Commerce: c20bbee; access/isolation/cleanup: d9e4aff (includes bc57d42 navigation fix); https://kan-sme.vercel.app; 2026-11-30 Africa/Kampala |
| Physical A | Model, OS, browser/version; phone or computer | TECNO CG7, Android 11, Chrome 158.0.8127.44; actual viewport 360×680, DPR 3; passed |
| Physical B | Model, OS, browser/version; independent storage | This Windows PC (build 26100), Chrome 158.0.8127.38, separate persistent headless profile |
| Scope | Test business/branch IDs; two different device IDs (no tokens) | Isolated business 14dd84c5-361b-41a5-9763-32748c31bf41; branch c093a955-4974-45e9-aaac-80baa0673f55; devices 6d94a383-4992-4829-b85c-dbc3bce0f11b and 1e097315-1220-47bb-83cd-396f947cdb71; no merchant books |
| Offline persistence | A receipt/ID survives physical offline reopen/unlock | Passed: Android Wi-Fi/mobile data off; receipt fdf08cc1-d835-4dc9-abe5-006b428e9aa6 survived offline page reload and PIN unlock |
| Concurrency | A offline while B completes its sale; both UUIDs persist | Passed: PC sale d97f6db6-d170-474f-8b69-be6a7f661cae while phone offline; cloud showed only PC 5,000 until reconnect |
| Replay | Same persisted IDs, exact counts; actual lost-ack evidence or unverified | Passed: test relay dropped committed Android HTTP response; all 4 queued IDs retained and replayed once, no duplicate sale/stock |
| Cash convergence | 2 completed sales, UGX 15,000; stock -1 | Passed: identical native ledger rows; actual phone Low stock (1) and -1 pc verified and screenshot inspected |
| Credit/collection | 5,000 → 3,000; stock -2 before void | Passed on actual Android/PC and cloud |
| Owner void | 2 completed/1 voided; balance -2,000; stock -1 | Passed: owner void cc317732-a681-4858-a9dd-8e5b89fb98a7; no repeated reversal |
| Close | A 62,000 / B 5,000; zero variance; both snapshots closed | Passed: both closed states/amounts identical; cloud overview 15,000 cash sales and 0 open shifts |
| Access propagation | Reset and disable after refresh; pending rows retained | Passed: old cached PIN works only before refresh; reset/disabled proof 401 without ack; disabled user removed; same pending shift retained and acknowledged after enable with different PIN |
| Isolation | Other branch unchanged; till IDs/binding unchanged | Passed: foreign write 403/no ack; foreign query remains own-branch scoped; both bindings unchanged; control stock stays 10 |
| Cleanup | Disposable data/credentials retired only after evidence/backup | Passed: no pending rows; both native fixture books/cookies and generated PC profile removed; both cloud businesses absent; private manifest deleted; original phone Wi-Fi/mobile data restored |
| Operator record | Executor/date and unresolved defects | Codex via authorized Android USB CDP and native desktop Chrome, 2026-11-30; all bounded Step 08 checks passed; Step 09/Resend incomplete |

Do not mark Step 08 complete until every required physical check has evidence
and defects are fixed/retested. Keep this record free of secrets and customer
personal data. Automated preflight results belong in HANDOFF.md and commit checks.

## Final reconciliation and limits

Original shifts: A `49bda4fa-2201-4af7-88d7-9ab38023dd03` closed at 62,000;
B `0722bd9f-f08d-43a3-a1e0-220a12b5cbc1` closed at 5,000; both variance zero.
Access used a no-sale zero-float shift `616e4eab-da37-4f8b-8aa5-b02ca9d76504`.
Its mutation `8610ea97-f3e1-47d1-9eea-e6641a350e04` stayed pending while disabled
and was acknowledged after reactivation; that shift closed at zero. A separate
no-sale owner shift `d376985d-0be2-406b-87fa-b325fba4e24c` found during final
reconciliation was closed at zero through the UI. All four closed shifts matched
on both devices with zero variance and expected cash summing to 67,000.

USB reauthorization, a phone foreground overlay and harness navigation/assertion
errors interrupted earlier attempts. They are not passes. The corrected final
access and cleanup stages passed without repeating commerce mutations. The lost
acknowledgement was a controlled test relay drop after a real server commit;
it was not a naturally occurring carrier outage. The PC cache-access subcheck
used Chrome's network disconnection on the real PC. Headless native desktop
Chrome was used, not a second emulated phone. Fresh-device restore and seven
real shop days remain Step 09; Resend remains deferred.

## Opt-in physical harness

`scripts/step08-fixture.cjs` creates disposable businesses and temporary owner
sessions only when `KAN_PHYSICAL_FIXTURE=1`. Its manifest must be a generated
`kan-step08-physical-<uuid>.json` directly inside the current user's TEMP folder.
That file contains private test credentials: never print, share or commit it.
Privately match the configured database to the selected deployed SHA first.

With the authorized Android Chrome USB connection, run fixture `create`, then
`control` to create the separate isolation control. Run
`scripts/check-physical-sync.py --fixture <private-file> --stage setup`, then
`commerce`, then `access`. The harness uses the actual Android browser through
USB CDP and a separate persistent desktop Chrome profile. Phone Wi-Fi/mobile
data are really disabled and restored; a controlled committed-response drop
tests acknowledgement loss. The desktop PIN-cache subcheck disconnects that
browser's network rather than turning off the PC's internet adapter. Record
these methods accurately; neither is a claim about a real carrier outage.

The harness keeps progress, ledger evidence and device versions separately in a
non-secret TEMP evidence file. A failed stage preserves the isolated books for
inspection; never discard pending rows to force a pass. After access/isolation
reconcile and fixture `status` confirms the control stock is unchanged, run the
harness `cleanup`, then fixture `cleanup`. Local cleanup refuses other branches
or pending rows. Server cleanup verifies generated business/branch identity,
deletes only those fixtures and asserts absence before removing the private
manifest. Remove only the task's ADB forward (`tcp:39228`) when finished. Other
phone origins, browser tabs, accounts and merchant books must remain untouched.
