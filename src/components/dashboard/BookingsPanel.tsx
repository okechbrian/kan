"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { db, type BookingRecord } from "../../lib/db";
import { ownerContext } from "../../lib/dashboard/access";
import { bookingDay, ugandaDay } from "../../lib/commerce/booking-time";
import { bookingPaid } from "../../lib/commerce/booking-payments";
import { ugx } from "../../lib/money";
import { getDeviceToken } from "../../lib/sync";

type Service = { id: string; name: string; duration_min: number; price_ugx: number; active: boolean };
type Appointment = { id: string; customer_name: string; customer_phone: string; service_name: string;
  scheduled_at: string; duration_min: number; status: string; staff_id: string | null; staff_name: string; revision: number; price_ugx: number | null;
  payments: { id: string; amount_ugx: number; reference: string }[] };
type Calendar = {
  staff: { id: string; name: string }[]; services: Service[]; bookings: Appointment[];
  reminders: Pick<Appointment, "id" | "scheduled_at" | "customer_name" | "service_name">[];
  hours: { user_id: string; weekday: number; opens: number; closes: number }[];
};
const blankService = { id: "", name: "", duration_min: 30, price_ugx: 0, active: true };
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (minutes: number) =>
  String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
const timeLabel = (value: string) => new Date(value).toLocaleTimeString("en-GB", {
  timeZone: "Africa/Kampala", hour: "2-digit", minute: "2-digit",
});

async function request(query: string, options?: RequestInit) {
  const response = await fetch("/api/platform/bookings" + query, {
    cache: "no-store", signal: AbortSignal.timeout(50000), ...options,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(String(result.error ?? "The booking calendar is unavailable.").replaceAll("_", " "));
  return result;
}

export function BookingsPanel() {
  const [day, setDay] = useState(ugandaDay());
  const [data, setData] = useState<Calendar | null>(null);
  const [local, setLocal] = useState<BookingRecord[]>([]);
  const [service, setService] = useState<Service>(blankService);
  const [hoursFor, setHoursFor] = useState("");
  const [weekday, setWeekday] = useState(1);
  const [opens, setOpens] = useState("09:00");
  const [closes, setCloses] = useState("17:00");
  const [staffId, setStaffId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [time, setTime] = useState("09:00");
  const [moving, setMoving] = useState<Appointment | null>(null);
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);

  const loadId = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadId.current;
    const actor = await ownerContext();
    const earlier = await db.bookings.where("shop_id").equals(actor.shopId).toArray();
    if (version === loadId.current) setLocal(earlier);
    const next: Calendar = await request("?" + new URLSearchParams({ shop: actor.shopId, day }));
    if (version === loadId.current) setData(next);
  }, [day]);

  useEffect(() => {
    setData(null);
    void load().catch(error => setMessage(error.message));
  }, [load]);

  async function save(command: Record<string, unknown>, retry = false) {
    setBusy(true);
    setMessage("");
    try {
      const actor = await ownerContext();
      const device = getDeviceToken();
      if (!device) throw new Error("Pair this branch's till before changing its calendar.");
      const body = retry ? command : { ...command, shopId: actor.shopId, requestId: crypto.randomUUID() };
      if (body.shopId !== actor.shopId) throw new Error("Select the original branch before retrying.");
      setPending(body);
      let response: Response;
      try {
        response = await fetch("/api/platform/bookings", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + device },
          body: JSON.stringify({ ...body, actor: { id: actor.userId, pin } }), signal: AbortSignal.timeout(50000),
        });
      } catch {
        throw new Error("Request outcome is unknown. Retry the same action.");
      }
      if (response.status < 500) setPending(null);
      const result = await response.json();
      if (!response.ok) throw new Error(String(result.error ?? "The calendar could not be saved.").replaceAll("_", " "));
      setMessage("Calendar saved.");
      if (body.action === "create" || body.action === "move") {
        setMoving(null);
        setCustomerName("");
        setCustomerPhone("");
      }
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the calendar.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  const ready = !!data && !busy && !pending && /^\d{4,6}$/.test(pin);
  const activeService = data?.services.some(item => item.id === serviceId && item.active);
  const bookingHours = data?.hours.find(row => row.user_id === staffId && row.weekday === bookingDay(day)?.weekday);
  const selectedHours = data?.hours.find(row => row.user_id === hoursFor && row.weekday === weekday);
  const canBook = ready && !!staffId && !!time && (moving !== null || (!!customerName.trim() && activeService));
  return <div className="space-y-6">
    <header><h1 className="text-3xl font-bold">Bookings & appointments</h1>
      <p className="text-sm">Shared branch calendar · Uganda time</p></header>
    <div className="flex flex-wrap gap-3">
      <label className="block text-sm font-bold">Calendar date
        <input className="input mt-1 block min-h-11" type="date" value={day} disabled={busy || !!pending}
          onChange={event => { if (event.target.value) setDay(event.target.value); }} />
      </label>
      <label className="block text-sm font-bold">Owner PIN for calendar changes
        <input className="input mt-1 block min-h-11" type="password" autoComplete="off" inputMode="numeric"
          maxLength={6} value={pin} disabled={busy} onChange={event => setPin(event.target.value)} />
      </label>
      <button className="btn-secondary min-h-11 self-end" type="button" disabled={busy || !!pending}
        onClick={() => void load().catch(error => setMessage(error.message))}>Refresh calendar</button>
      {pending && <button className="btn-primary min-h-11 self-end" type="button" disabled={busy || !/^\d{4,6}$/.test(pin)}
        onClick={() => void save(pending, true)}>Retry same action</button>}
    </div>
    {message && <p role="status" className="break-words text-sm">{message}</p>}
    {data && <>
      <section className="card space-y-2 p-4">
        <h2 className="text-xl font-bold">Upcoming appointment reminders</h2>
        {!data.reminders.length && <p className="text-sm">No appointments in the next 24 hours.</p>}
        {data.reminders.map(item => <button key={item.id} type="button" className="btn-secondary block min-h-11 text-left"
          disabled={busy || !!pending} onClick={() => setDay(ugandaDay(new Date(item.scheduled_at)))}>
          {ugandaDay(new Date(item.scheduled_at))} · {timeLabel(item.scheduled_at)} · {item.customer_name} · {item.service_name}
        </button>)}
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="text-xl font-bold">Appointments</h2>
        {!data.bookings.length && <p className="text-sm">No appointments on this date.</p>}
        {data.bookings.map(booking => { const paid = bookingPaid(booking.payments); return <article key={booking.id} className="space-y-2 rounded-lg border p-3">
          <p className="break-words font-bold">{timeLabel(booking.scheduled_at)} · {booking.customer_name} · {booking.service_name}</p>
          <p className="break-words text-sm">{booking.staff_name || "Unassigned"} · {booking.duration_min} min · {booking.status}</p>
          <p className="break-all text-sm">Reference {booking.id}</p>
          {booking.revision > 0 && <div className="space-y-2 text-sm">
            {booking.price_ugx === null ? <p>Agreed price needs confirmation.</p> : <p>
              Price {ugx(booking.price_ugx)} · Net paid {ugx(paid)}
              {booking.status === "scheduled" && <> · Due {ugx(booking.price_ugx - paid)}</>}
            </p>}
            {booking.payments.map(entry => <p className="break-words" key={entry.id}>
              {entry.amount_ugx < 0 ? "Refund" : "Payment"} {ugx(Math.abs(entry.amount_ugx))} · {entry.reference}
            </p>)}
            {(booking.status === "scheduled" || (booking.status === "completed" && paid > 0)) &&
              <form key={booking.revision} className="grid gap-2 sm:grid-cols-2" onSubmit={event => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const common = { bookingId: booking.id, revision: booking.revision };
                const amount = Number(form.get("amount"));
                void save(booking.price_ugx === null ? { ...common, action: "price", price: amount } :
                  { ...common, action: form.get("kind"), amount, reference: form.get("reference"), confirmed: form.has("confirmed") });
              }}>
                <label className="font-bold">{booking.price_ugx === null ? "Original agreed price (UGX)" : "Amount (UGX)"}
                  <input name="amount" required type="number" min={booking.price_ugx === null ? 0 : 1} max={2147483647}
                    className="input mt-1 block min-h-11 w-full" />
                </label>
                {booking.price_ugx !== null && <>
                  <label className="font-bold">External transaction
                    <select name="kind" className="input mt-1 block min-h-11 w-full">
                      {booking.status === "scheduled" && <option value="payment">Payment received</option>}
                      <option value="refund">Refund sent</option>
                    </select>
                  </label>
                  <label className="font-bold">Transaction reference
                    <input name="reference" required maxLength={120} className="input mt-1 block min-h-11 w-full" />
                  </label>
                  <label className="flex min-h-11 items-center gap-2">
                    <input name="confirmed" required type="checkbox" /> I confirm this transaction took place outside Kan
                  </label>
                </>}
                <button className="btn-secondary min-h-11 self-end" disabled={!ready}>
                  {booking.price_ugx === null ? "Set agreed price" : "Record transaction"}
                </button>
              </form>}
          </div>}
          {booking.status === "scheduled" && booking.revision > 0 && <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-11" disabled={busy || !!pending}
              onClick={() => { setMoving(booking); setStaffId(booking.staff_id ?? ""); setTime(timeLabel(booking.scheduled_at)); }}>Reschedule</button>
            <button type="button" className="btn-secondary min-h-11" disabled={!ready || booking.price_ugx === null || paid !== booking.price_ugx}
              onClick={() => void save({ action: "complete", bookingId: booking.id, revision: booking.revision })}>Complete appointment</button>
            <button type="button" className="btn-secondary min-h-11" disabled={!ready || paid !== 0}
              onClick={() => void save({ action: "cancel", bookingId: booking.id, revision: booking.revision })}>Cancel appointment</button>
          </div>}
        </article>; })}
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="text-xl font-bold">{moving ? "Reschedule appointment" : "Book an appointment"}</h2>
        {moving && <p className="text-sm">{moving.customer_name} · {moving.service_name}. Choose the new calendar date and time.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {!moving && <>
            <label className="block text-sm font-bold">Service
              <select className="input mt-1 block min-h-11 w-full" value={serviceId} onChange={event => setServiceId(event.target.value)}>
                <option value="">Choose a service</option>
                {data.services.filter(item => item.active).map(item => <option key={item.id} value={item.id}>{item.name} · {ugx(item.price_ugx)}</option>)}
              </select>
            </label>
            <label className="block text-sm font-bold">Customer name
              <input className="input mt-1 block min-h-11 w-full" value={customerName} maxLength={100} onChange={event => setCustomerName(event.target.value)} />
            </label>
            <label className="block text-sm font-bold">Customer phone
              <input className="input mt-1 block min-h-11 w-full" type="tel" value={customerPhone} maxLength={30} onChange={event => setCustomerPhone(event.target.value)} />
            </label>
          </>}
          <label className="block text-sm font-bold">Appointment staff
            <select className="input mt-1 block min-h-11 w-full" value={staffId} onChange={event => setStaffId(event.target.value)}>
              <option value="">Choose a staff member</option>
              {data.staff.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Start time on calendar date
            <input className="input mt-1 block min-h-11 w-full" type="time" value={time} onChange={event => setTime(event.target.value)} />
          </label>
        </div>
        {staffId && <p className="text-sm">{bookingHours
          ? "Staff hours " + clock(bookingHours.opens) + " to " + clock(bookingHours.closes)
          : "This staff member has no hours on the selected weekday."}</p>}
        <button type="button" className="btn-primary min-h-11" disabled={!canBook || !bookingHours} onClick={() => void save(moving
          ? { action: "move", bookingId: moving.id, revision: moving.revision, day, time, staffId }
          : { action: "create", bookingId: crypto.randomUUID(), day, time, staffId, serviceId, customerName, customerPhone })}>
          {moving ? "Save new appointment time" : "Confirm appointment"}
        </button>
        {moving && <button type="button" className="btn-secondary min-h-11" onClick={() => setMoving(null)}>Stop rescheduling</button>}
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="text-xl font-bold">Service catalogue</h2>
        <label className="block text-sm font-bold">Edit service
          <select className="input mt-1 block min-h-11 w-full" value={service.id} onChange={event =>
            setService(data.services.find(item => item.id === event.target.value) ?? blankService)}>
            <option value="">Add a new service</option>
            {data.services.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-bold">Service name
            <input className="input mt-1 block min-h-11 w-full" value={service.name} maxLength={100}
              onChange={event => setService({ ...service, name: event.target.value })} />
          </label>
          <label className="block text-sm font-bold">Duration in minutes
            <input className="input mt-1 block min-h-11 w-full" type="number" min={5} max={480} value={service.duration_min}
              onChange={event => setService({ ...service, duration_min: Number(event.target.value) })} />
          </label>
        </div>
        <label className="block text-sm font-bold">Service price (UGX)
          <input className="input mt-1 block min-h-11" type="number" min={0} max={2147483647} value={service.price_ugx}
            onChange={event => setService({ ...service, price_ugx: Number(event.target.value) })} />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={service.active} onChange={event => setService({ ...service, active: event.target.checked })} />
          Accept new bookings for this service
        </label>
        <button type="button" className="btn-secondary min-h-11" disabled={!ready || !service.name.trim()}
          onClick={() => {
            const serviceId = service.id || crypto.randomUUID();
            setService({ ...service, id: serviceId });
            void save({ action: "service", serviceId, name: service.name, duration: service.duration_min, price: service.price_ugx, active: service.active });
          }}>Save service</button>
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="text-xl font-bold">Weekly staff hours</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-bold">Staff member for hours
            <select className="input mt-1 block min-h-11 w-full" value={hoursFor} onChange={event => setHoursFor(event.target.value)}>
              <option value="">Choose a staff member</option>
              {data.staff.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Weekday
            <select className="input mt-1 block min-h-11 w-full" value={weekday} onChange={event => setWeekday(Number(event.target.value))}>
              {weekdays.map((label, day) => <option key={label} value={day}>{label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Opening time
            <input className="input mt-1 block min-h-11 w-full" type="time" value={opens} onChange={event => setOpens(event.target.value)} />
          </label>
          <label className="block text-sm font-bold">Closing time
            <input className="input mt-1 block min-h-11 w-full" type="time" value={closes} onChange={event => setCloses(event.target.value)} />
          </label>
        </div>
        {hoursFor && <p className="text-sm">{selectedHours ? "Saved hours " + clock(selectedHours.opens) + " to " + clock(selectedHours.closes) : "No hours saved for this weekday."}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary min-h-11" disabled={!ready || !hoursFor || !opens || !closes}
            onClick={() => void save({ action: "hours", staffId: hoursFor, weekday, opens, closes })}>Save staff hours</button>
          <button type="button" className="btn-secondary min-h-11" disabled={!ready || !selectedHours}
            onClick={() => void save({ action: "hours", staffId: hoursFor, weekday, closed: true })}>Close this weekday</button>
        </div>
      </section>
    </>}
    {local.length > 0 && <section className="card space-y-2 p-4">
      <h2 className="text-xl font-bold">Earlier appointments on this till</h2>
      <p className="text-sm">Review these before booking the same time on the shared calendar.</p>
      {local.map(booking => <p className="break-words text-sm" key={booking.id}>
        {booking.scheduled_at.replace("T", " ")} · {booking.customer_name} · {booking.service_name} · {booking.status} · {booking.id}
      </p>)}
    </section>}
  </div>;
}
