"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ownerContext } from "../../lib/dashboard/access";
import { ugandaDay } from "../../lib/commerce/booking-time";
import { ugx } from "../../lib/money";
import { getDeviceToken } from "../../lib/sync";
import { generateId } from "../../lib/uuid";
import { Input } from "../ui";

type RecordView = {
  id: string; sale_id: string; product_name: string; serial: string;
  warranty_months: number; warranty_until: string | null; status: string;
};
type Sale = {
  id: string; date: string; total: number; status: string;
  items: { id: string; name: string; sold: number; returned: number; available: number; serials: RecordView[] }[];
};
type RecentSale = { id: string; created_at: string; total: number };
type Registration = { requestId: string; shopId: string; saleId: string; productId: string; serial: string; warrantyMonths: number };
const endpoint = "/api/platform/serials";

async function responseData<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Could not read serials.");
  return body;
}

async function read<T>(shopId: string, search: Record<string, string> = {}) {
  return responseData<T>(await fetch(endpoint + "?" + new URLSearchParams({ shop: shopId, ...search }), {
    cache: "no-store", signal: AbortSignal.timeout(50000),
  }));
}

function WarrantyRecord({ record }: { record: RecordView }) {
  return <div className="break-words rounded-xl border p-3 text-sm">
    <p className="font-bold">{record.product_name} · {record.serial}</p>
    <p>{record.status}{record.warranty_until ? " · Ends " + record.warranty_until.slice(0, 10) : ""}</p>
    <p className="break-all">Sale {record.sale_id}</p>
  </div>;
}

export function SerialsPanel() {
  const [recent, setRecent] = useState<RecentSale[]>([]);
  const [saleId, setSaleId] = useState("");
  const [sale, setSale] = useState<Sale | null>(null);
  const [productId, setProductId] = useState("");
  const [serial, setSerial] = useState("");
  const [months, setMonths] = useState("");
  const [pin, setPin] = useState("");
  const [lookup, setLookup] = useState("");
  const [record, setRecord] = useState<RecordView | null>(null);
  const [pending, setPending] = useState<Registration | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const loading = useRef(false);

  useEffect(() => {
    let active = true;
    void ownerContext().then(owner => read<{ recent: RecentSale[] }>(owner.shopId))
      .then(data => { if (active) setRecent(data.recent); })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, []);

  async function search(kind: "sale" | "serial", value: string) {
    if (loading.current || sending.current || !value.trim()) return;
    loading.current = true;
    setBusy(true);
    setMessage("");
    if (kind === "sale") {
      setSale(null);
      setProductId("");
    } else setRecord(null);
    try {
      const owner = await ownerContext();
      if (kind === "sale") {
        const data = await read<{ sale: Sale }>(owner.shopId, { sale: value.trim() });
        setSale(data.sale);
        setSaleId(data.sale.id);
      } else {
        const data = await read<{ record: RecordView }>(owner.shopId, { serial: value.trim() });
        setRecord(data.record);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not search.");
    } finally {
      loading.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent, retry?: Registration) {
    event.preventDefault();
    if (sending.current || loading.current || !/^\d{4,6}$/.test(pin)) return;
    if (!retry && (!sale || !sale.items.some(item => item.id === productId && item.available > 0) || !months.trim())) return;
    sending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const owner = await ownerContext();
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this branch’s till before registering a serial.");
      const command = retry ?? { requestId: generateId(), shopId: owner.shopId, saleId: sale!.id,
        productId, serial, warrantyMonths: Number(months) };
      if (command.shopId !== owner.shopId) throw new Error("Return to the original branch to retry.");
      setPending(command);
      const response = await fetch(endpoint, { method: "POST", signal: AbortSignal.timeout(50000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ ...command, actor: { id: owner.userId, pin } }) });
      if (response.status < 500) setPending(null);
      await responseData(response);
      setSerial("");
      setMessage("Serial registered.");
      const data = await read<{ sale: Sale }>(owner.shopId, { sale: command.saleId });
      setSale(data.sale);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not register the serial.");
    } finally {
      setPin("");
      sending.current = false;
      setBusy(false);
    }
  }

  return <div className="space-y-6">
    <header>
      <h1 className="text-3xl font-bold">Serials & warranties</h1>
      <p className="mt-2 text-sm">Register a unit after its sale syncs. Warranty terms start on the sale date in Uganda time.</p>
    </header>
    {message && <p role="status" className="rounded-xl border p-3">{message}</p>}
    <form className="card space-y-3" onSubmit={event => { event.preventDefault(); void search("serial", lookup); }}>
      <h2 className="text-xl font-bold">Find a warranty</h2>
      <Input label="Serial to find" value={lookup} onChange={event => setLookup(event.target.value)} required maxLength={100} />
      <button className="btn-secondary" disabled={busy || !!pending}>Find serial</button>
      {record && <WarrantyRecord record={record} />}
    </form>
    <form className="card space-y-3" onSubmit={event => { event.preventDefault(); void search("sale", saleId); }}>
      <h2 className="text-xl font-bold">Find a synced sale</h2>
      {recent.length > 0 && <label className="block text-sm font-bold">Recent completed sales
        <select aria-label="Recent completed sales" className="input mt-1 block min-h-11 w-full" value=""
          disabled={busy || !!pending} onChange={event => void search("sale", event.target.value)}>
          <option value="">Choose a sale</option>
          {recent.map(row => <option key={row.id} value={row.id}>{ugandaDay(new Date(row.created_at))} · {ugx(row.total)} · {row.id.slice(0, 8).toUpperCase()}</option>)}
        </select>
      </label>}
      <Input label="Receipt sale ID" value={saleId} onChange={event => setSaleId(event.target.value)} required maxLength={128} />
      <button className="btn-secondary" disabled={busy || !!pending}>Find sale</button>
    </form>
    {sale && <section className="card space-y-3">
      <h2 className="text-xl font-bold">Sale on {ugandaDay(new Date(sale.date))}</h2>
      <p className="break-all text-sm">{sale.id} · {ugx(sale.total)} · {sale.status}</p>
      {sale.items.map(item => <div key={item.id} className="space-y-2 border-t pt-2">
        <p>{item.name} · {item.available} available to register</p>
        {item.serials.map(row => <WarrantyRecord key={row.id} record={row} />)}
      </div>)}
      {(pending || sale.items.some(item => item.available > 0)) && <form className="space-y-3" onSubmit={event => void save(event, pending ?? undefined)}>
        <label className="block text-sm font-bold">Sold item
          <select aria-label="Sold item" className="input mt-1 block min-h-11 w-full" value={productId}
            required={!pending} disabled={busy || !!pending} onChange={event => setProductId(event.target.value)}>
            <option value="">Choose an item</option>
            {sale.items.filter(item => item.available > 0).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <Input label="Serial number" required={!pending} disabled={busy || !!pending} maxLength={100} value={serial} onChange={event => setSerial(event.target.value)} />
        <Input label="Warranty months (0 for none)" type="number" required={!pending} disabled={busy || !!pending}
          min={0} max={120} step={1} value={months} onChange={event => setMonths(event.target.value)} />
        <Input label="Current owner PIN" type="password" inputMode="numeric" required autoComplete="off" maxLength={6}
          disabled={busy} value={pin} onChange={event => setPin(event.target.value)} />
        <button className="btn-primary" disabled={busy || !/^\d{4,6}$/.test(pin)}>
          {pending ? "Retry registration" : "Register serial"}
        </button>
      </form>}
    </section>}
  </div>;
}
