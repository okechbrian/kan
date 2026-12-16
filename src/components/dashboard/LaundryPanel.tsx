"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ownerContext } from "../../lib/dashboard/access";
import { getDeviceToken } from "../../lib/sync";
import { generateId } from "../../lib/uuid";
import { nextLaundryState, type LaundryState } from "../../lib/verticals/wave2";
import { Input } from "../ui";

type Ticket = { id: string; number: number; customer_name: string; items: string; piece_count: number; status: LaundryState };
type Page = { tickets: Ticket[]; next: number | null };
type Command = { requestId: string; shopId: string } & (
  { action: "receive"; customerName: string; items: string; pieceCount: number } |
  { action: "advance"; ticketId: string; from: LaundryState }
);
const labels = { received: "Received", washing: "Washing", ready: "Ready", collected: "Collected" };
const actions = { received: "Record drop-off", washing: "Start washing", ready: "Mark ready", collected: "Confirm collection" };
const endpoint = "/api/platform/laundry";

async function result<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Could not load laundry tickets.");
  return body;
}

export function LaundryPanel() {
  const [customerName, setCustomerName] = useState("");
  const [items, setItems] = useState("");
  const [pieceCount, setPieceCount] = useState("1");
  const [pin, setPin] = useState("");
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState<Page | null>(null);
  const [pending, setPending] = useState<Command | null>(null);
  const [collecting, setCollecting] = useState<Ticket | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const writing = useRef(false);
  const readVersion = useRef(0);

  const load = useCallback(async (before?: number) => {
    const version = ++readVersion.current;
    setLoading(true);
    try {
      const owner = await ownerContext();
      const query = new URLSearchParams({ shop: owner.shopId, status });
      if (before) query.set("before", String(before));
      const data = await result<Page>(await fetch(endpoint + "?" + query, { cache: "no-store", signal: AbortSignal.timeout(50000) }));
      if (readVersion.current === version) {
        setPage(previous => before && previous ? { ...data, tickets: [...previous.tickets, ...data.tickets] } : data);
      }
    } catch (error) {
      if (readVersion.current === version) setMessage(error instanceof Error ? error.message : "Could not load tickets.");
    } finally {
      if (readVersion.current === version) setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    setPage(null);
    setCollecting(null);
    void load();
    return () => { readVersion.current += 1; };
  }, [load]);

  async function send(details: Omit<Extract<Command, {action:"receive"}>, "requestId" | "shopId"> |
    Omit<Extract<Command, {action:"advance"}>, "requestId" | "shopId">, retry?: Command) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      const owner = await ownerContext();
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this branch’s till before changing tickets.");
      const command: Command = retry ?? { ...details, shopId: owner.shopId, requestId: generateId() };
      if (command.shopId !== owner.shopId) throw new Error("Return to the original branch before retrying.");
      setPending(command);
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
        body: JSON.stringify({ ...command, actor: { id: owner.userId, pin } }), signal: AbortSignal.timeout(50000),
      });
      if (response.status < 500) setPending(null);
      await result(response);
      setMessage(command.action === "receive" ? "Drop-off recorded." : "Ticket updated.");
      setCollecting(null);
      if (command.action === "receive") {
        setCustomerName("");
        setItems("");
        setPieceCount("1");
      }
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the ticket.");
    } finally {
      setPin("");
      setBusy(false);
      writing.current = false;
    }
  }

  const canWrite = !busy && !loading && /^\d{4,6}$/.test(pin);
  const count = Number(pieceCount);
  function receive(event: FormEvent) {
    event.preventDefault();
    if (canWrite && !pending) void send({ action: "receive", customerName, items, pieceCount: count });
  }
  function advance(ticket: Ticket) {
    void send({ action: "advance", ticketId: ticket.id, from: ticket.status });
  }

  return <div className="space-y-6">
    <header>
      <h1 className="text-3xl font-bold">Laundry tickets</h1>
      <p className="mt-2 text-sm">Track pieces from drop-off to collection on this branch’s paired till.</p>
    </header>
    {message && <p role="status" className="rounded-xl border p-3 text-sm">{message}</p>}
    <Input label="Current owner PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={6}
      disabled={busy} value={pin} onChange={event => setPin(event.target.value)} />
    {pending && <section className="card space-y-3">
      <p>Retry the saved action if its outcome is unclear. It will apply only once.</p>
      <button type="button" className="btn-primary" disabled={!canWrite} onClick={() => void send(pending, pending)}>Retry ticket action</button>
      <button type="button" className="btn-secondary ml-2" disabled={busy}
        onClick={() => { setPending(null); setCollecting(null); void load(); }}>Refresh ticket list</button>
    </section>}
    <form className="card space-y-3" onSubmit={receive}>
      <h2 className="text-xl font-bold">Receive laundry</h2>
      <Input label="Customer name" required maxLength={100} value={customerName} onChange={event => setCustomerName(event.target.value)} />
      <Input label="Item description" required maxLength={300} value={items} onChange={event => setItems(event.target.value)} />
      <Input label="Piece count" type="number" min={1} max={9999} step={1} required value={pieceCount} onChange={event => setPieceCount(event.target.value)} />
      <button className="btn-primary" disabled={!canWrite || !!pending || !page || !customerName.trim() || !items.trim()}>Record drop-off</button>
    </form>
    <section className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-bold">Ticket list
          <select className="input mt-1 block min-h-11" value={status} disabled={busy} onChange={event => setStatus(event.target.value)}>
            <option value="open">Open tickets</option><option value="collected">Collected tickets</option>
          </select>
        </label>
        <button type="button" className="btn-secondary" disabled={busy || loading} onClick={() => void load()}>Refresh tickets</button>
      </div>
      {loading && <p role="status">Loading tickets…</p>}
      {page?.tickets.length === 0 && <p>{status === "open" ? "Record a drop-off to start a ticket." : "Collected tickets will appear here."}</p>}
      {page?.tickets.map(ticket => {
        const next = nextLaundryState(ticket.status);
        return <article key={ticket.id} className="card space-y-2 break-words">
          <h2 className="font-bold">Ticket #{ticket.number} · {labels[ticket.status]}</h2>
          <p>{ticket.customer_name} · {ticket.piece_count} {ticket.piece_count === 1 ? "piece" : "pieces"}</p>
          <p>{ticket.items}</p>
          {next === "collected" && collecting?.id === ticket.id ? <div className="space-y-2">
            <p>Confirm that all {ticket.piece_count} pieces were handed over.</p>
            <button type="button" className="btn-primary" disabled={!canWrite || !!pending} onClick={() => advance(ticket)}>Confirm collection</button>
            <button type="button" className="btn-secondary ml-2" disabled={busy} onClick={() => setCollecting(null)}>Back</button>
          </div> : next && <button type="button" className="btn-secondary" disabled={!canWrite || !!pending}
            onClick={() => next === "collected" ? setCollecting(ticket) : advance(ticket)}>
            {next === "collected" ? "Mark collected" : actions[next]}
          </button>}
        </article>;
      })}
      {page?.next && <button type="button" className="btn-secondary" disabled={loading || busy}
        onClick={() => void load(page.next!)}>Load older tickets</button>}
    </section>
  </div>;
}
