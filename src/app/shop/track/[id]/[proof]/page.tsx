import { notFound } from "next/navigation";
import { readOrderTracking } from "../../../../../lib/platform/store-orders";
import { getServerDb } from "../../../../../lib/server-db";
import { isOrderStatus, ORDER_LABELS } from "../../../../../lib/store/fulfilment";

export const dynamic = "force-dynamic";
export const metadata = { title: "Order tracking", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function TrackingPage({ params }: { params: { id: string; proof: string } }) {
  const db = getServerDb();
  const order = db && await readOrderTracking(db, params.id, params.proof);
  if (!order || !isOrderStatus(order.status)) notFound();
  const date = new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" });
  return <main className="min-h-screen bg-cream px-4 py-8 text-navy">
    <section className="card mx-auto max-w-md space-y-4 p-5">
      <header>
        <p className="text-sm font-semibold">Order tracking</p>
        <h1 className="break-words text-2xl font-bold">{order.shopName}</h1>
      </header>
      <p className="text-xl font-bold">{ORDER_LABELS[order.status]}</p>
      {order.tracking && <p className="break-words">Tracking reference {order.tracking}</p>}
      <p className="text-sm">Updated {date.format(order.updatedAt)}</p>
      <a className="btn-secondary min-h-[44px]" href="">Refresh status</a>
    </section>
  </main>;
}
