"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { estimateRecipe, recipeQuantity, type RecipeIngredient } from "../../lib/commerce/recipes";
import { ownerContext } from "../../lib/dashboard/access";
import { ugx } from "../../lib/money";
import { ProductionPostingPanel } from "./ProductionPostingPanel";
import { getDeviceToken } from "../../lib/sync";

type Version = { id: string; version: number; yield_qty: number; output_unit: string; output_name: string; ingredients: RecipeIngredient[] };
type Ingredient = { productId: string; quantity: number };
type RecipeData = {
  products: { id: string; name: string; unit: string; active: boolean }[];
  versions: Version[];
  stock: { id: string; unit: string; available: number }[];
};

async function recipeRequest(query: string, options?: RequestInit) {
  const response = await fetch("/api/platform/recipes" + query, {
    cache: "no-store", signal: AbortSignal.timeout(50000), ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Recipes could not be loaded.");
  return data;
}

export function RecipesPanel() {
  const [data, setData] = useState<RecipeData | null>(null);
  const [output, setOutput] = useState("");
  const [loadedOutput, setLoadedOutput] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [baseVersion, setBaseVersion] = useState(0);
  const [yieldQty, setYieldQty] = useState(1);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [productId, setProductId] = useState("");
  const [runs, setRuns] = useState(1);
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const generation = useRef(0);

  const load = useCallback(async (resetDraft: boolean) => {
    const current = ++generation.current;
    setLoading(true);
    try {
      const actor = await ownerContext();
      const next: RecipeData = await recipeRequest("?" + new URLSearchParams({ shop: actor.shopId, output }));
      if (current !== generation.current) return;
      setData(next);
      setLoadedOutput(output);
      if (resetDraft) {
        const latest = next.versions[0];
        setSelected(latest?.id ?? "");
        setBaseVersion(latest?.version ?? 0);
        setYieldQty(latest?.yield_qty ?? 1);
        setIngredients(latest?.ingredients.map(({ productId, quantity }) => ({ productId, quantity })) ?? []);
      }
    } catch (error) {
      if (current === generation.current) setMessage(error instanceof Error ? error.message : "Could not read recipes.");
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [output]);

  useEffect(() => { void load(true); }, [load]);

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext();
      const device = getDeviceToken();
      if (!device) throw new Error("Connect this branch's till before saving recipes.");
      const command = pending ?? {
        requestId: crypto.randomUUID(), shopId: actor.shopId, outputId: output, version: baseVersion,
        yieldQty, ingredients,
      };
      if (command.shopId !== actor.shopId) throw new Error("Select the original branch before retrying.");
      setPending(command);
      let response: Response;
      try {
        response = await fetch("/api/platform/recipes", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
          signal: AbortSignal.timeout(50000), body: JSON.stringify({ ...command, actor: { id: actor.userId, pin } }),
        });
      } catch { throw new Error("Save outcome unknown. Retry the same recipe request."); }
      if (response.status < 500) setPending(null);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Recipe could not be saved.");
      setMessage("Recipe version saved.");
      await load(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Recipe could not be saved.");
    } finally { setBusy(false); setPin(""); }
  }

  const version = data?.versions.find(row => row.id === selected);
  const currentProduct = loadedOutput === output ? data?.products.find(row => row.id === output) : undefined;
  let estimate: ReturnType<typeof estimateRecipe> | null = null;
  if (version && recipeQuantity(runs)) {
    try {
      estimate = estimateRecipe(version.yield_qty, version.ingredients, runs, new Map(data?.stock.map(row => [row.id, row])));
    } catch { /* The quantity is valid but the scaled cost exceeds the supported range. */ }
  }
  const locked = busy || loading || !!pending;
  return <><section className="card space-y-4 p-4">
    <div>
      <h2 className="text-xl font-bold">Recipes and bills of materials</h2>
      <p className="text-sm">Plan ingredients in catalogue units. Saving a recipe leaves stock unchanged.</p>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 flex-1 text-sm font-bold">Output product
        <select className="input mt-1 block min-h-11 w-full" value={output} disabled={locked}
          onChange={event => { generation.current++; setMessage(""); setProductId(""); setOutput(event.target.value); }}>
          <option value="">Choose an output product</option>
          {data?.products.map(row => <option key={row.id} value={row.id}>{row.name} ({row.unit}){row.active ? "" : " · Archived"}</option>)}
        </select>
      </label>
      <button type="button" className="btn-secondary min-h-11" disabled={locked} onClick={() => void load(false)}>Refresh stock</button>
    </div>
    {message && <p role="status" className="break-words text-sm">{message}</p>}
    {loading && <p className="text-sm">Loading recipes…</p>}
    {data && !data.products.length && <p className="text-sm">Add products to this branch and sync the till before making a recipe.</p>}
    {!loading && !!data?.versions.length && currentProduct && <div className="space-y-3 rounded-lg border p-3">
      <h3 className="font-bold">Plan a production quantity</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm font-bold">Recipe version
          <select className="input mt-1 block min-h-11 w-full" value={selected} onChange={e => setSelected(e.target.value)}>
            {data.versions.map(row => <option key={row.id} value={row.id}>Version {row.version}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold">Number of batches
          <input className="input mt-1 block min-h-11 w-full" type="number" min={1} max={1000000}
            value={runs} onChange={e => setRuns(Number(e.target.value))} />
        </label>
      </div>
      {estimate && version ? <>
        <p className="break-words text-sm font-bold">{estimate.yield} {version.output_unit} · {version.output_name} · Estimated ingredients {ugx(estimate.total)}</p>
        {estimate.lines.map(line => <p className="break-words text-sm" key={line.productId}>{line.name} · Need {line.required} {line.unit}
          {" · "}Available {line.available} · {line.shortage ? "Short " + line.shortage : "Enough stock"} · {ugx(line.cost)}</p>)}
        <p className="text-sm">Costs come from the saved recipe version. Availability uses synced stock and excludes expired or reserved stock.</p>
      </> : <p className="text-sm">Enter a supported whole batch count to estimate this recipe.</p>}
    </div>}
    {!loading && currentProduct?.active && <form className="space-y-3 rounded-lg border p-3" onSubmit={event => { event.preventDefault(); void save(); }}>
      <h3 className="font-bold">{data?.versions.length ? "Save a new recipe version" : "Create recipe"}</h3>
      <fieldset className="space-y-3" disabled={locked}>
        <label className="text-sm font-bold">Batch yield ({currentProduct.unit})
          <input className="input mt-1 block min-h-11 w-full" type="number" min={1} max={1000000} required
            value={yieldQty} onChange={e => setYieldQty(Number(e.target.value))} />
        </label>
        {ingredients.map((line, index) => {
          const product = data?.products.find(row => row.id === line.productId);
          return <div key={line.productId} className="grid items-end gap-2 sm:grid-cols-[1fr_auto]">
            <label className="break-words text-sm font-bold">{product?.active ? product.name + " (" + product.unit + ")" : "Unavailable ingredient"}
              <input className="input mt-1 block min-h-11 w-full" type="number" min={1} max={1000000} required
                value={line.quantity} onChange={e => setIngredients(ingredients.map((row, i) => i === index ? { ...row, quantity: Number(e.target.value) } : row))} />
            </label>
            <button type="button" className="btn-secondary min-h-11" onClick={() => setIngredients(ingredients.filter(row => row.productId !== line.productId))}>Remove</button>
          </div>;
        })}
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-bold">Ingredient product
            <select className="input mt-1 block min-h-11 w-full" value={productId} onChange={e => setProductId(e.target.value)}>
              <option value="">Choose an ingredient</option>
              {data?.products.filter(row => row.active && row.id !== output && !ingredients.some(line => line.productId === row.id))
                .map(row => <option key={row.id} value={row.id}>{row.name} ({row.unit}){row.active ? "" : " · Archived"}</option>)}
            </select>
          </label>
          <button type="button" className="btn-secondary min-h-11" disabled={!productId || ingredients.length >= 50}
            onClick={() => { setIngredients([...ingredients, { productId, quantity: 1 }]); setProductId(""); }}>Add ingredient</button>
        </div>
      </fieldset>
      <label className="text-sm font-bold">Owner PIN
        <input className="input mt-1 block min-h-11" type="password" inputMode="numeric" maxLength={6} autoComplete="off"
          value={pin} onChange={e => setPin(e.target.value)} disabled={busy || loading} />
      </label>
      {!pending && (data?.versions[0]?.version ?? 0) !== baseVersion && <button type="button" className="btn-secondary min-h-11"
        onClick={() => void load(true)}>Discard draft and load current recipe</button>}
      <button className="btn-primary min-h-11" disabled={busy || loading || !/^\d{4,6}$/.test(pin) || !ingredients.length ||
        (!pending && (data?.versions[0]?.version ?? 0) !== baseVersion)}>
        {pending ? "Retry same save" : "Save recipe version"}
      </button>
    </form>}
  </section><ProductionPostingPanel recipe={currentProduct?.active ? version : undefined} runs={runs} /></>;
}
