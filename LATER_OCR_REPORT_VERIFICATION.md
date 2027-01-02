# Later plan — OCR verification of a printed sales report at shift close

**Status:** Plan only. Not authorized for implementation until owner signs off.
**Placement:** This is a later idea, outside the sequential plan. It is not a numbered step. Step 17 in `LOCKED_PLAN.md` and `IMPLEMENTATION_PLAN.md` is sale pricing, verified deployed at 22d1d4c. The current authorized work is Step 51, the tenant-data AI assistant (D129). This file does not change that order and does not authorize any work.
**Depends on:** The existing shift close, the `Tender` records, offline sync, and the printable Sales report (Step 41.01). Step 16 purchasing is cloud-only; this plan's offline path must not depend on it.
**Inspiration:** Allan Tumuhimbise's Scan & Keep (Mea Global Inc) — OCR on till slips to recover where money went. KAN adapts it: at close, the till photographs a printed sales report for the shift's period and checks it against the ledger.

---

## 1. The problem this solves

KAN's shift-close computes **expected cash** from ledger entries: float + cash sales + cash deni collections − draws − expenses − change. The attendant counts notes and coins and enters the number. Variance = counted − expected.

That works only if the ledger is honest. **Okulya** — staff eating stock, voiding sales silently, marking cash as MoMo — never touches the expected-cash math because the system has no independent witness. A report printed from the ledger and kept on paper is one artifact that exists outside the database. If the printed figures later disagree with the ledger, something changed after printing or someone altered the books, and the owner can see it without being in the room.

This is a **zero-trust audit at the physical-digital boundary**. It does not replace the ledger. It verifies it.

A single sale receipt cannot do this job. Kan receipts are per sale, and DOMAIN.md says an on-screen receipt is optional and printing is not required. The document to photograph is a printed **Sales report** (see §4).

## 2. Design principles (from DOMAIN.md)

- Automation is **not AI**. It removes the second notebook; the owner still verifies numbers.
- Busy-counter rule: tap-tap-done. No paragraph typing. The photo does the reading.
- Allow negative stock with a warning rather than blocking — the same philosophy applies here: a failed OCR read must never block shift close. It degrades to "photo captured, review pending."
- Integer UGX only. Never floating point. OCR-extracted amounts must be parsed to integers or flagged.

## 3. OCR engine choice

### Primary: Tesseract 5.x via tesseract.js (browser)

- **Cost:** Unlimited free. Runs on the till device. No network required — critical for offline dukas.
- **Accuracy (2026 benchmarks):** ~92% on clean printed text, ~78% on phone photos. Digit accuracy on thermal receipts is the weak point: ~77–79% of numeric words read exactly.
- **Fragility:** Collapses on tilt >3–5°, low DPI, faded thermal print. Requires preprocessing (deskew, adaptive binarization) before the engine runs.
- **Page segmentation:** Use `--psm 6` (uniform block) for receipt layouts; `--psm 4` (single column) as fallback. Default `--psm 3` misreads right-aligned price columns as separate blocks.
- **Language packs:** English + Swahili trained data. Ugandan till slips mix both.

### Fallback: Google Cloud Vision API (DOCUMENT_TEXT_DETECTION)

- **Cost:** First 1,000 units/month free, then $1.50 per 1,000, $0.60 per 1,000 above 5M. Each image + feature = one billable unit.
- **Accuracy:** ~97% clean, ~91% phone photos, ~72% handwriting. Digit accuracy on receipts ~97%.
- **Trigger:** Only when Tesseract confidence scores fall below threshold (see §5). Do not call Vision on every photo — burn the free tier on failures only.
- **Privacy note:** Images leave the device. Document this in the privacy policy before enabling. For a duuka's sales data this is low-sensitivity, but it must be disclosed.

### What NOT to use

- **Google Document AI Expense Parser:** $0.10/document. Overkill and paid for one-page receipts.
- **Amazon Textract:** 3-month free trial only for new accounts. Not sustainable.
- **Vision LLMs (Gemini):** ~$0.73/1,000 photos. Reserve for a later hybrid pass if Tesseract+Vision both fail.

## 4. Where it plugs into the existing flow

### The document to photograph

- **Sales report (Step 41.01)** exists and has a Print button. For the selected Uganda business dates it shows gross sales, returns, net sales, completed sales, and a payment-method table (cash, MTN MoMo, Airtel Money, credit) for completed sales before returns. Screen, CSV and print use the same figures (D102).
- It is filtered by **Uganda business date, not by shift**. Sales belong to a shift (`Sale.shift_id`), but the Sales report has no shift filter. If one shift covers the whole business day, the day's report matches that shift. If a day has more than one shift, the day's printed report covers all of them, and the ledger side must use the same dates.
- **Till close report (Step 43.05)** is per shift, but it shows only opened, closed, opening float, expected cash, counted cash and variance. It has no sales totals or payment split, and no print control was found on that page. It is not the document for the OCR sales comparison.
- The scheduled daily sales report (Step 44) covers the previous completed Uganda business day and offers a CSV download. No print control was found there.

A shop with no printer cannot produce the paper. The photo step is skippable, so close still works.

### Current close (DOMAIN.md § Evening)

1. System shows expected cash.
2. Attendant counts, enters counted amount.
3. System shows variance.
4. System shows MoMo recorded today.
5. Shift ends.

### Proposed close (later, not authorized)

1. System shows expected cash. *(unchanged)*
2. Attendant counts, enters counted amount. *(unchanged)*
3. **New:** Prompt — "Photograph the printed Sales report for this shift's day." Camera opens, attendant snaps the printed report (or skips).
4. System runs Tesseract locally. Extracts: the report's date or date range, gross sales, returns, net sales, and the payment-method totals if printed.
5. If confidence < threshold → auto-escalate to Google Vision (if online) or mark "low confidence, review."
6. System compares the OCR sales totals with the ledger's sales totals for the same period, and each payment-method total with the matching tender total. Mismatch → flagged, not blocking.
7. Variance is shown as before (counted cash vs expected cash). Separately, an OCR cross-check line reads: "Printed gross sales UGX X vs ledger gross sales UGX Y — match / mismatch," with the same for each payment method.
8. Shift ends. Photo stored (local + optional cloud) linked to the Shift record.

**Non-negotiable:** Step 3 is skippable. A duuka with no printer, a dead phone battery, or a hostile attendant must still close. The OCR layer is advisory evidence, not a gate.

## 5. Confidence and failure handling

- Per-word confidence from Tesseract (0–100). Aggregate per-field: date, totals, line items.
- **Green (≥ 85):** auto-compare, show result.
- **Amber (50–84):** show extracted values with a "verify" badge; owner must confirm before the cross-check counts as clean.
- **Red (< 50) or no text:** attempt Vision fallback if online; otherwise store photo + raw text, flag for review, close proceeds.
- Never auto-post OCR numbers into the ledger. OCR populates a *comparison record*, not books. The ledger remains authoritative; the photo is the witness.

## 6. Data model additions

Additive only. No rewrites of existing tables.

```
ReportPhoto
  id, shop_id, shift_id, user_id,
  created_at,
  image_url (local path or object URL),
  ocr_engine (tesseract|vision|none),
  ocr_raw_text (text),
  ocr_confidence (integer 0-100, nullable),
  extracted_period_from (Uganda date, nullable),
  extracted_period_to (Uganda date, nullable),
  extracted_gross_sales_ugx (integer, nullable),
  extracted_returns_ugx (integer, nullable),
  extracted_net_sales_ugx (integer, nullable),
  extracted_cash_ugx (integer, nullable),
  extracted_mtn_momo_ugx (integer, nullable),
  extracted_airtel_money_ugx (integer, nullable),
  extracted_credit_ugx (integer, nullable),
  status (captured|parsed|low_confidence|review_pending|reviewed),
  review_note (text, nullable),
  reviewed_by_user_id (nullable), reviewed_at (nullable)

Shift (existing) gains optional:
  report_photo_id (nullable FK)
```

The comparison is like-for-like and derived at read time:

- Printed gross sales vs the ledger's gross sales for the same period.
- Printed returns and net sales vs the ledger's returns and net sales for the same period.
- Each printed payment-method total vs the matching tender total (cash, MTN MoMo, Airtel Money, credit) for completed sales in the same period.
- The period is the Uganda business date or date range printed on the report. When the shift is the only shift on that date, this is the shift's sales. When a date has several shifts, compare against all sales on those dates, not one shift.

Do **not** compare against `Shift.expected_cash`. Expected cash is opening float + cash sales + cash deni collections − cash draws − cash expenses − change already accounted. It leaves out mobile money and deni sales, so it would disagree with a sales total even when the shift balances. Expected cash stays the comparison for the counted cash (variance), which is unchanged.

Do not persist a separate "match" boolean — recompute it so ledger corrections propagate.

## 7. Preprocessing pipeline (before Tesseract)

Mandatory, in order:

1. **Grayscale** conversion.
2. **Resize** to ~300 DPI equivalent (normalize long edge to 2000px).
3. **Deskew** via Hough-line or projection-profile angle detection. This is the single highest-impact step — Tesseract drops from ~100% to ~31% field recovery on a 3–5° tilt.
4. **Adaptive binarization** (Sauvola threshold) to kill phone shadows and thermal fade.
5. **Noise removal** (small morphological open) only if confidence still low after steps 1–4 — avoid over-processing, which can erase fine 8pt text.

Implement as a pure function chain in the till's client code (OpenCV.js or a minimal canvas pipeline). No server round-trip for the happy path.

## 8. Parser: raw text → structured fields

Tesseract returns flat text. The parser is KAN-specific regex + heuristics, not a generic NLP model:

- **Date / period:** match `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, or Uganda-format day-first patterns, including the Sales report's "From" and "To" Uganda dates. Cross-check against the shift's `opened_at` / `closed_at` (Uganda calendar day).
- **Sales totals:** read the labelled `Gross sales`, `Returns` and `Net sales` figures. If a label is missing or two candidates conflict, flag amber rather than guessing.
- **Payment split:** read the payment-method table (`Cash`, `MTN MoMo`, `Airtel Money`, `Credit`). Compare each against the matching `Tender` totals for completed sales in the same period.
- **Item lines:** optional. The Sales report lists top products with quantity and revenue. Useful later for cross-checking `SaleLine` counts, not required for the money audit.

All extracted integers validated: non-negative, ≤ reasonable shop-day ceiling (configurable, default 50,000,000 UGX). Out-of-range → red flag, no auto-compare.

## 9. Phased implementation

These phases are only a proposal for if and when the owner authorizes this later idea. They are not steps in `IMPLEMENTATION_PLAN.md`.

### Phase A — Capture only (1–2 days)

- Add "Photograph the printed Sales report" prompt to close UI. Store image locally, link to Shift.
- No OCR yet. Proves the workflow and UI don't break close.
- Acceptance: close with photo, close without photo, offline close with photo, photo survives backup/restore.

### Phase B — Tesseract in browser (3–5 days)

- Bundle tesseract.js + English/Swahili trained data. Run preprocessing + OCR client-side on captured photo.
- Parser extracts period, sales totals and payment-method totals. Display comparison lines on close screen.
- Acceptance: on 20 real printed Sales report photos (mix of clean/tilted/faded), ≥ 15 produce a green or amber parse; zero crashes; close never blocked.

### Phase C — Vision fallback (2–3 days)

- Server-side endpoint calling Cloud Vision DOCUMENT_TEXT_DETECTION, triggered only on red/amber Tesseract results when online.
- Confidence threshold tuning from Phase B data.
- Acceptance: red Tesseract cases that are online get a Vision second read; offline red cases degrade gracefully to review-pending.

### Phase D — Review workflow (2 days)

- Owner-facing list of review-pending report photos. Confirm/reject extracted totals. Rejection writes an audit note, does not alter books.
- Acceptance: owner can clear the queue; rejected parses never touch ledger totals.

### Phase E — Hardening (ongoing)

- Collect misread examples into a fixture set. Tune PSM, preprocessing, and parser regexes.
- Measure: % of closes with a green OCR cross-check over 30 real shop days.

## 10. Security and sync

- Report photos are **shop-scoped** like everything else. Attendants capture; owners review. PIN checks on review actions follow existing owner-only patterns.
- Photos are **not** part of the till JSON backup by default (size). Store metadata in backup; images sync opportunistically like device tokens — best-effort, non-blocking.
- OCR runs **locally first**. The Vision fallback is the only path that transmits images off-device. Disclose in privacy policy.
- No OCR output is writable through normal device mutation sync. Review confirmations are owner-PIN-gated cloud writes, same pattern as Step 16 purchase postings.

## 11. What this is not

- Not expense OCR (supplier invoices come later — different parser, different trust model).
- Not a replacement for physical cash counting. The attendant still counts. OCR checks the printed sales figures against the ledger; the cash count checks the cash in the drawer against expected cash.
- Not automatic fraud detection. It makes discrepancies visible; the owner decides what they mean.
- Not in v1 scope per DOMAIN.md's "automation is not AI" line — but it is the thinnest possible AI: a camera reading a report the shop printed. The judgment stays human.
- Not a numbered step, and not authorized. It does not move ahead of Step 51 or any other item in the sequential plan.

## 12. Success metric

Over 30 consecutive real shop days at one pilot duuka:

- ≥ 80% of closes have a captured photo of the printed Sales report.
- ≥ 60% of captured photos parse green (auto-compared, no review needed).
- Zero shift closes blocked by the OCR layer.
- At least one documented case where OCR mismatch caught a ledger error or okulya event the variance number alone did not surface.

---

## Agent instructions

If you are picking up this file: do **not** implement. It is a later plan, not an authorized step, and it is not Step 17. Do not add it to the sequential order in `IMPLEMENTATION_PLAN.md` or `LOCKED_PLAN.md`. If the owner later authorizes it, produce your own implementation plan from Phase A, with file-level estimates mapped to the existing repo structure (check `LOCKED_PLAN.md` and `DOMAIN.md` for phase numbering and entity names — use those names, do not invent parallels). Flag any conflict with the existing steps before writing code. Ask the owner to authorize Phase A before starting.
