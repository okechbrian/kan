"use client";

import { ownerRows } from "../../lib/dashboard/access";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { db } from "../../lib/db";
import { ugx } from "../../lib/money";
import { deniAlerts, expiryAlerts, stockAlerts } from "../../lib/analytics/alerts";
import { ShiftReportNotifications } from "./ShiftReportNotifications";
import { ProductRankingNotification } from "./ProductRankingNotification";
import { StockNotifications } from "./StockNotifications";
import { StaffNotifications } from "./StaffNotifications";
import { NewOrderNotifications } from "./NewOrderNotifications";
import { StatusBadge } from "../site/StatusBadge";

type FeedItem = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  href: string;
};

export function NotificationsPanel() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      const [products, batches, customers, reservedOrders, bookings] =
        await Promise.all([
          ownerRows(db.products),
          ownerRows(db.batches),
          ownerRows(db.customers),
          ownerRows(db.reserved_orders),
          ownerRows(db.bookings),
        ]);

      const feed: FeedItem[] = [];

      for (const s of stockAlerts(products)) {
        feed.push({
          id: `stk-${s.productId}`,
          kind: s.level === "out" ? "Out of stock now" : "Low stock",
          title: `${s.name} (${s.quantity} left)`,
          detail: s.level === "out" ? "Out of stock — restock soon." : "Below reorder level.",
          href: "/app/products",
        });
      }

      const expired = expiryAlerts(batches.filter(batch => batch.ledger_tracked && batch.quantity > 0).map(batch => ({
        id: batch.id, productId: batch.product_id, quantity: batch.quantity, expiryDate: batch.expiry_date,
      }))).filter(batch => batch.status === "expired");
      for (const batch of expired) {
        feed.push({
          id: "exp-" + batch.batchId,
          kind: "Expired stock on this till",
          title: "Batch " + batch.batchId.slice(0, 6),
          detail: batch.quantity + " units expired " + batch.expiryDate + ".",
          href: "/stock/batches",
        });
      }

      for (const d of deniAlerts(customers, 0)) {
        feed.push({
          id: `deni-${d.customerId}`,
          kind: "Customer deni",
          title: `${d.name} owes ${ugx(d.balance)}`,
          detail: "Open customer ledger to collect payment.",
          href: `/customers/${d.customerId}`,
        });
      }

      for (const r of reservedOrders.filter((x) => x.status === "held")) {
        feed.push({
          id: `res-${r.id}`,
          kind: "Reserved order",
          title: `${r.customer_name} · ${ugx(r.total - r.deposit_ugx)} balance`,
          detail: "Held layaway / pay-later order.",
          href: "/app/reserved-orders",
        });
      }

      for (const b of bookings.filter((x) => x.status === "scheduled")) {
        feed.push({
          id: `bk-${b.id}`,
          kind: "Upcoming booking",
          title: `${b.customer_name} — ${b.service_name}`,
          detail: b.scheduled_at.replace("T", " "),
          href: "/app/bookings",
        });
      }

      setItems(feed);
      setLoading(false);
    }
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight text-navy">Notifications</h1>
          <StatusBadge state="now" />
        </div>
      </header>

      <NewOrderNotifications />
      <StaffNotifications />
      <StockNotifications />
      <ProductRankingNotification kind="least" />
      <ShiftReportNotifications />
      <StockNotifications kind="expiry" />
      <ProductRankingNotification kind="most" />

      {loading ? (
        <div className="card text-sm text-navy/60">Checking shop notifications...</div>
      ) : items.length === 0 ? (
        <div className="card flex items-center gap-3 bg-teal-soft text-sm font-semibold text-navy">
          <Bell className="h-5 w-5 shrink-0" aria-hidden="true" />
          No other shop alerts.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="card flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <span className="rounded-full bg-guava-soft px-2.5 py-0.5 text-[10px] font-bold uppercase text-navy">
                  {item.kind}
                </span>
                <h2 className="mt-2 text-base font-bold text-navy">{item.title}</h2>
                <p className="text-xs text-navy/70">{item.detail}</p>
              </div>
              <Link href={item.href} className="btn-secondary text-xs">
                Open →
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
