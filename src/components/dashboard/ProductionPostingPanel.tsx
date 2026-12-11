"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProductionManifest } from "../../lib/commerce/production";
import { recipeQuantity } from "../../lib/commerce/recipes";
import { ownerContext } from "../../lib/dashboard/access";
import { ugx } from "../../lib/money";
import { getDeviceToken, pullSync } from "../../lib/sync";

type Run = { id: string; batch_code: string; product_name: string; unit: string; qty_produced: number;
  cost_ugx: number; notes: string; manifest: ProductionManifest; created_at: string };
type Page = { rows: Run[]; next: string; warehouses: { id: string; name: string }[] };
type Recipe = { id: string; version: number; output_unit: string; output_name: string; yield_qty: number };

export function ProductionPostingPanel({ recipe, runs }: { recipe?: Recipe; runs: number }) {
  const [rows, setRows] = useState<Run[]>([]);
  const [next, setNext] = useState("");
  const [warehouses, setWarehouses] = useState<Page["warehouses"]>([]);
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);

  const load = useCallback(async (cursor = "") => {
    const actor = await ownerContext();
    const response = await fetch("/api/platform/production?" + new URLSearchParams({ shop: actor.shopId, cursor }),
      { cache: "no-store", signal: AbortSignal.timeout(50000) });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Production history is unavailable.");
    const data: Page = body;
    setRows(old => cursor ? [...old, ...data.rows.filter(row => !old.some(previous => previous.id === row.id))] : data.rows);
    setNext(data.next);
    setWarehouses(data.warehouses);
    setError("");
  }, []);

  useEffect(() => { void load().catch(() => setError("Connect an owner account to read posted runs.")); }, [load]);

  async function submit(form: HTMLFormElement) {
    const fields = new FormData(form);
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext();
      const token = getDeviceToken();
      if (!token) throw new Error("Connect this branch's till before posting a run.");
      const command = pending ?? {
        shopId: actor.shopId, requestId: crypto.randomUUID(), recipeId: recipe?.id, runs,
        usable: Number(fields.get("usable")), code: fields.get("code"), reason: fields.get("reason"),
        warehouseId: fields.get("warehouse") || null, expiry: fields.get("expiry") || null, confirmed: fields.has("confirmed"),
      };
      if (command.shopId !== actor.shopId) throw new Error("Select the original branch before retrying.");
      let response: Response;
      let result: { error?: string };
      try {
        response = await fetch("/api/platform/production", {
          method: "POST", signal: AbortSignal.timeout(50000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ ...command, actor: { id: actor.userId, pin } }),
        });
        result = await response.json();
      } catch {
        setPending(command);
        throw new Error("Posting outcome unknown. Re-enter your PIN and retry the same run.");
      }
      setPending(response.status >= 500 ? command : null);
      if (!response.ok) throw new Error(result.error ?? "Production posting failed.");
      setMessage("Production posted. Batch " + String(command.code).trim().toUpperCase() + ".");
      form.reset();
      const refresh = await Promise.allSettled([load(), pullSync()]);
      if (refresh.some(item => item.status === "rejected") || (refresh[1].status === "fulfilled" && !refresh[1].value)) {
        setMessage("Production posted. Refresh history or sync the till to see the updated stock.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Production posting failed.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const expected = recipe && recipeQuantity(runs) ? recipe.yield_qty * runs : 0;
  return <section className="card space-y-4 p-4">
    <h2 className="text-xl font-bold">Post production and view run history</h2>
    {message && <p className="break-words text-sm" role="status">{message}</p>}
    {expected || pending ? <form key={pending ? "pending" : recipe?.id + ":" + runs} className="space-y-3 rounded-lg border p-3" onSubmit={event => {
      event.preventDefault();
      void submit(event.currentTarget);
    }}>
      {pending ? <p className="text-sm">Retry batch {String(pending.code)} with the same saved details.</p> : <>
        <p className="break-words text-sm font-bold">{recipe?.output_name} · Version {recipe?.version} · Expected {expected} {recipe?.output_unit}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold">Production batch code
            <input name="code" className="input mt-1 block min-h-11 w-full" required maxLength={60} />
          </label>
          <label className="text-sm font-bold">Usable output ({recipe?.output_unit})
            <input name="usable" className="input mt-1 block min-h-11 w-full" required type="number" min={0} max={Math.min(expected, 2147483647)} />
          </label>
          <label className="text-sm font-bold">Output expiry, if applicable
            <input name="expiry" className="input mt-1 block min-h-11 w-full" type="date" />
          </label>
          <label className="text-sm font-bold">Output storage
            <select name="warehouse" className="input mt-1 block min-h-11 w-full">
              <option value="">Till / unassigned</option>
              {warehouses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-sm font-bold">Reason for waste or lost output
          <input name="reason" className="input mt-1 block min-h-11 w-full" maxLength={240} />
        </label>
        <p className="text-sm">The gap between expected yield and usable output is recorded as waste. Kan uses ingredient stock from the earliest eligible lots first.</p>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input name="confirmed" type="checkbox" required /> I confirm the ingredients were used and this usable output was counted
        </label>
      </>}
      <label className="block text-sm font-bold">Owner PIN for production
        <input className="input mt-1 block min-h-11" type="password" inputMode="numeric" maxLength={6} autoComplete="off"
          value={pin} disabled={busy} onChange={event => setPin(event.target.value)} />
      </label>
      <button className="btn-primary min-h-11" disabled={busy || !/^\d{4,6}$/.test(pin)}>
        {pending ? "Retry same run" : "Post production run"}
      </button>
    </form> : <p className="text-sm">Select a saved recipe version and batch count above to post a run.</p>}
    <div className="space-y-2">
      <button type="button" className="btn-secondary min-h-11" disabled={busy}
        onClick={() => void load().catch(error => setError(error.message))}>Refresh run history</button>
      {error && <p className="text-sm" role="status">{error}</p>}
      {!rows.length && !error && <p className="text-sm">No posted production runs.</p>}
      {rows.map(row => <details key={row.id} className="rounded-lg border p-3">
        <summary className="min-h-11 cursor-pointer break-words text-sm font-bold">
          {row.batch_code} · {row.product_name} · {row.qty_produced} {row.unit} · {row.manifest.day}
        </summary>
        <p className="text-sm">Recipe version {row.manifest.recipeVersion} · Input cost {ugx(row.cost_ugx)} · Waste {row.manifest.wasteQty} {row.unit}</p>
        {!!row.manifest.lossUgx && <p className="text-sm">Production loss {ugx(row.manifest.lossUgx)}</p>}
        {row.notes && <p className="break-words text-sm">{row.notes}</p>}
        <h3 className="mt-3 font-bold">Ingredient lots</h3>
        {row.manifest.inputs.map((line, i) => <p key={i} className="break-words text-sm">
          {line.name} · {line.quantity} {line.unit} · {line.batchCode ?? "Till / unassigned"} · {ugx(line.unitCost)} per {line.unit}
          {line.estimated ? " (estimated)" : ""}
        </p>)}
        <h3 className="mt-3 font-bold">Output lots</h3>
        {row.manifest.outputs.length === 0 && <p className="text-sm">No usable output received.</p>}
        {row.manifest.outputs.map(lot => <p key={lot.batchId} className="break-words text-sm">
          {lot.batchId} · {lot.quantity} {row.unit} at {ugx(lot.unitCost)} each
        </p>)}
      </details>)}
      {next && <button type="button" className="btn-secondary min-h-11"
        onClick={() => void load(next).catch(error => setError(error.message))}>Show older runs</button>}
    </div>
  </section>;
}
