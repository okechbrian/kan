"use client";

import { useState } from "react";

export function ScannerCheck() {
  const [last, setLast] = useState("");
  return (
    <div className="mt-4 border-t border-ink/10 pt-3">
      <label className="block text-sm font-bold text-ink" htmlFor="scanner-check">
        Test scanner
      </label>
      <p id="scanner-help" className="my-2 text-sm text-ink/80">
        Tap here and scan a product label. Check the text against the label.
        This test won’t add anything to a sale.
      </p>
      <input
        id="scanner-check"
        aria-describedby="scanner-help"
        className="min-h-12 w-full rounded-xl border border-kan-navy/30 bg-white px-3 text-base text-ink focus:border-kan"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="Scan a barcode or QR code"
        onInput={() => setLast("")}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (!event.repeat && event.currentTarget.value) {
            setLast(event.currentTarget.value);
            event.currentTarget.value = "";
          }
        }}
      />
      <p role="status" className="mt-2 text-sm text-ink">
        {last ? <>Received <bdi className="break-all font-mono font-bold">{last}</bdi></>
          : "If the text stays in the box, check the Enter setting."}
      </p>
      {last && (
        <button type="button" className="min-h-11 font-semibold text-kan" onClick={() => setLast("")}>
          Clear result
        </button>
      )}
    </div>
  );
}
