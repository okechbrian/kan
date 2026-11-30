# Step 09: backup and restore recovery

Recovery substep: implemented; local mocked-browser and real HTTP drills passed. Seven real shop
days: **pending**, explicitly deferred by the owner on 2026-11-30 (D57).
This drill must not be described as a completed grocery field checkpoint.

## Operator recovery instructions

1. While the current books are accessible, unlock as owner, open More and choose
   Download backup. Save the JSON somewhere outside this browser/device. Keep
   it private: customer books and offline PIN verifiers are included; device
   bearer tokens, cloud passwords, session cookies and raw PIN proof are not.
   A local download left only on a lost phone is not a useful disaster backup.
2. If replacing books on an existing browser, download its current backup first.
   Never clear unsent work to make a connection appear healthy. Only the
   unlocked owner can replace existing books. For a new browser, open `/setup`
   and choose Restore backup. This entry refuses any existing books.
3. Choose the JSON, inspect branch names/export time/sale count, then confirm
   Restore these books. Cancel or an invalid file leaves the current books
   untouched. A storage failure rolls the database replacement back. Exported
   data is a point-in-time copy: later offline sales are absent from that file.
4. Unlock with the PIN saved in the backup. These restored books work offline.
   Restore clears the old native session, device token, pairing device ID,
   cursor and binding. Old in-flight sync responses cannot rewrite them.
5. For a cloud branch, sign in to the existing owner workspace, choose the
   **same branch**, enter its current owner PIN twice and select Reconnect local
   books. This authenticates online and replaces only device credentials; it
   preserves the restored books and exact pending IDs. A different branch or
   business is refused. Use another empty browser for a different till.
6. Unlock as owner and let Sync finish. PIN reset/disabled staff state remains
   authoritative on the server. Rejected work stays pending: keep its backup
   for owner review rather than changing IDs, deleting entries or forcing an
   acknowledgement. Ordinary restored pending work must reach zero and match
   the cloud before the till is called recovered.
7. Compare sale IDs/counts, stock movements, deni ledger and each shift close.
   Repeat sync, lock/reopen, and confirm totals do not change. Download a new
   backup after reconciliation. If browser storage was lost without a backup,
   Connect till in an empty browser recovers **only already committed cloud
   books**. It cannot recover unsent sales that existed solely on the lost
   device.

Version 3 keeps original pending mutation IDs, order and transaction groups in
one consistent snapshot with the books. Already synced rows are not requeued.
Version 1/2 files remain readable; they did not save the original outbox, so
restore rebuilds sale cohorts from their rows. Legacy stale staff/catalogue
records may require owner review on reconnect; never promise a clean cloud
replay of every old file. All extended local tables remain backed up, but this
does not make their incomplete cloud workflows available. A multi-branch local
file is preserved locally; this single-branch pairing flow refuses mixed books
instead of discarding other branches. Keep the original file for recovery.

## Acceptance fixture and gates

K09.01 complete/credential-free v3 snapshot and durable pending IDs; K09.02 fresh
browser file validation/preview/confirmation/atomic rollback; K09.03 same-branch
owner reconnect without replacing local books; K09.04 browser data loss, offline
restored books, actual HTTP sync, cloud-only recovery and duplicate replay;
K09.05 runbook/CI/deployment evidence. K09.06 real shop days remains pending.

The generated isolated fixture starts with 2 units at UGX 5,000 and customer
balance zero. In a disconnected browser, open with 50,000 float, sell 2 cash
units (10,000), sell 1 credit unit (5,000), collect 2,000 cash, void the credit
sale as owner, and close at 62,000 with zero variance. Expected final stock 0,
customer credit -2,000, 1 completed cash sale and 1 voided credit sale. Download
the backup before upload, destroy only that disposable browser context, restore
into a separate fresh context, reconnect and upload. A third context recovers
from cloud alone. Restore the original file again and replay; all row IDs and
money must remain identical. No merchant books or hardware storage is erased.

Default `scripts/check-backup-recovery.py --base http://localhost:3100` runs at
360/1440px with mocked HTTP transport and real browser IndexedDB/file download
and upload. CI runs this gate. `KAN_RECOVERY_FIXTURE=1` with a private manifest
from `scripts/step09-fixture.cjs create` opts into the same browser drill over
real HTTP; no mocks for pair/sync. Match the fixture database to the deployment
first. Use `--fixture <private TEMP manifest>`; never print or commit that file.
Run fixture `status` for reconciliation and `cleanup` only after success. Its
generated business name/IDs are checked before deletion, and absence is asserted.
Browser profiles are disposable; downloaded private backup is removed on success.

| Evidence | Result |
|---|---|
| Unit regressions | 274 passed, 15 opt-in skipped; rollback, stale response, credential reset, exact queue IDs, wrong branch/reference, unbalanced file and atomic empty-destination guards |
| Browser recovery | Passed at 360/1440px with real browser storage/file operations and mocked HTTP; invalid/cancel, offline restore, reconnect, cloud-only and duplicate replay |
| Real HTTP recovery and scoped cleanup | Passed against the built local app and configured Neon database without pair/sync mocks; stock 0, deni -2,000, expected cash 62,000, variance 0; generated tenant absence asserted |
| Existing browser workflows and render | Offline till, onboarding, account recovery, pairing, staff, owner overview and 260 renders passed |
| Lint / build / standalone typecheck / CI | Local lint/tests passed; final built-code checks and CI are recorded in the commit checks |
| Matching Vercel production deployment | Required final READY/matching SHA/alias + deployed HTTP recovery gate; recorded in acceptance/backup-recovery on the commit |
| Seven real shop days | **Pending — actual field test required** |

## Real field checklist — deferred under D61

D60 initially restored this gate; the owner subsequently authorized Step 12, and D61 defers the field days again without completion. Track evidence in FIELD_TEST_LOG.md. No days are verified yet.

The owner and one keeper must select a real shop and start date. Enter actual
products/prices, keep both a safe backup and the starting cash/stock record, and
use Kan for real trading. Every evening close and reconcile cash, sales, credit,
collections and stock; record outages, sync discrepancies and every return to
paper. Never fabricate seven days by changing clocks or replaying fixtures.

| Shop day | Real date / keeper | Close / stock / deni reconciliation | Defects / follow-up |
|---|---|---|---|
| 1 | Pending | Pending | Pending |
| 2 | Pending | Pending | Pending |
| 3 | Pending | Pending | Pending |
| 4 | Pending | Pending | Pending |
| 5 | Pending | Pending | Pending |
| 6 | Pending | Pending | Pending |
| 7 | Pending | Pending | Pending |

No full Step 09 field sign-off follows from an automated
pass. Step 12 is separately authorized by D61. Resend live delivery remains separately deferred.
