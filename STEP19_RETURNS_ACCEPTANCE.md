# Step 19 returns acceptance

In Transactions & orders, choose Return / refund on a synced original sale. Select physical return quantities by original line. Allocate exactly the original returned value across remaining tender caps. Cash refunds count against the current open shift. Confirm an external MoMo payout and enter its reference. Review the customer collection history before entering unpaid credit reduction or reimbursement of collected credit.

The server keeps the original sale and close, uses the original stock batch and cost, and serializes the stock, cash, credit and audit rows. An uncertain response can be retried with the saved command and fresh PIN. Keep the same request until it resolves. If the server posted it but the till missed the download, sync the branch before close. Ordinary sales work offline.

Step 18 CI 46848111006 completed successfully. For Step 19, the isolated real database test passed original close preservation, same-command concurrency and replay, return stock, deni, cash close, authorization, reserved-row denial and conflict with a later void. Fixture removal was verified. Run the default lint, tests, build, typecheck, route render and browser workflows. The isolated test is opt-in using KAN_RETURN_INTEGRATION and a private fixture created and removed by the existing Step 18 harness. KAN_RETURN_BASE_URL selects deployed HTTP.

Resend and the seven real shop days remain pending.

Release checks passed locally: lint, 367 default tests (24 opt-in skipped), 115-page production build, standalone typecheck, and 268 route renders. Browser checks passed at 360 and 1440 px for the owner return form, lost-response same-command retry, native stock download and refund cash close. The first browser attempt timed out during fixture setup after reaching the configured database. The empty test business was identified, removed and absence verified. Browser setup now uses isolated mocked pairing. Production verification is tracked against the pushed commit.
