# Step 08: physical two-device offline sync

Status: **not field verified**. Automated tokens, fake IndexedDB, browser contexts
and desktop viewport emulation do not satisfy this physical-device gate.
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
Export an owner backup of these disposable books before the drill.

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
| Deployment | Main SHA, production URL, date/time in Uganda | Pending |
| Physical A | Model, OS, browser/version; phone or computer | TECNO CG7, Android 11, Chrome 158.0.8127.44; USB authorized; drill pending |
| Physical B | Model, OS, browser/version; independent storage | Pending |
| Scope | Test business/branch IDs; two different device IDs (no tokens) | Pending |
| Offline persistence | A receipt/ID survives physical offline reopen/unlock | Pending |
| Concurrency | A offline while B completes its sale; both UUIDs persist | Pending |
| Replay | Same persisted IDs, exact counts; actual lost-ack evidence or unverified | Pending |
| Cash convergence | 2 completed sales, UGX 15,000; stock -1 | Pending |
| Credit/collection | 5,000 → 3,000; stock -2 before void | Pending |
| Owner void | 2 completed/1 voided; balance -2,000; stock -1 | Pending |
| Close | A 62,000 / B 5,000; zero variance; both snapshots closed | Pending |
| Access propagation | Reset and disable after refresh; pending rows retained | Pending |
| Isolation | Other branch unchanged; till IDs/binding unchanged | Pending |
| Cleanup | Disposable data/credentials retired only after evidence/backup | Pending |
| Operator record | Executor/date and unresolved defects | Pending |

Do not mark Step 08 complete until every required physical check has evidence
and defects are fixed/retested. Keep this record free of secrets and customer
personal data. Automated preflight results belong in HANDOFF.md and commit checks.
