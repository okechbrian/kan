# Step 20 receipt and invoice delivery

Configure the logo and footer in Shop settings. A paired till sends these settings through the existing owner-authorized sync. Native backups preserve them. Existing issued invoices keep their original details. New issued invoices include their branding at issue time.

Open a receipt from the till or sales history, or open an issued unpaid invoice in Held orders. Print opens only the document. Download saves a standalone HTML file with its logo. Share opens the system share sheet where supported. Copy and download are available for use in a recipient-selected app. The share result confirms handoff to the device app, and delivery to the recipient is handled by that app.

Document issuance and delivery do not change stock, tenders or customer debt. The customer name on receipts is from the sale's linked branch customer. The exported invoice identifies an unpaid quote. A printer and configured email service are optional.

The additive Shop columns are installed using KAN_DOCUMENT_SCHEMA=1 node scripts/apply-document-schema.cjs on the configured database. Application and read verification passed. Lint, typecheck, production build, all 370 default tests, and 268 route renders passed. The browser workflow covers branding saving and sync, isolated print content, download and the device share call at 360, 390 and 1440 px. The device share call is exercised with a test double. Resend and seven real shop days remain pending.
The first real HTTP drill passed through synced branding and branded invoice download, then timed out intercepting the held checkout response. The isolated fixture was removed and absence verified. The test now handles an interrupted checkout response without dumping request headers.

2026-12-06: Production browser acceptance passed at 360 px. The workflow verified synced logo and footer, branded receipt and unpaid invoice downloads, document-only receipt printing and invoice share payload handoff to a browser test double. Checkout replay, stock, deni, cash close and backup reconnect passed. The earlier leftover fixture and the fresh run fixture were removed and their absence verified. CI 46931002913 had already passed. MTN MoMo, Resend and the seven real shop days remain pending.
