import Link from "next/link";
import { EmptyPanel } from "../dashboard/EmptyPanel";
import { StatusBadge } from "../site/StatusBadge";

const CHANNELS = [
  { name: "Online store", state: "now" as const },
  { name: "Product and catalogue sharing", state: "now" as const },
  { name: "Discover merchants", state: "now" as const },
];

export function ChannelsPanel() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-black tracking-tight">Channels</h1>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {CHANNELS.map((channel) => (
          <div
            key={channel.name}
            className="card flex min-h-11 items-center justify-between gap-2"
          >
            <span className="text-sm font-semibold">{channel.name}</span>
            <StatusBadge state={channel.state} />
          </div>
        ))}
      </div>

      <section className="card space-y-3">
        <h2 className="text-base font-bold text-ink">WooCommerce connector</h2>
        <Link href="/app/store#marketplace-orders" className="btn-secondary min-h-[44px] text-sm">Open marketplace inbox</Link>
      </section>

      <EmptyPanel
        title="Share your storefront"
        message="Copy the catalogue link from Online store, or open the buyer catalogue to copy a product link."
        state="now"
        action={
          <Link href="/app/store" className="btn-secondary text-sm">Manage catalogue</Link>
        }
      />

      <EmptyPanel
        title="Discover merchants"
        message="Browse public storefronts or manage this branch’s directory listing."
        state="now"
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/discover" className="btn-secondary min-h-[44px] text-sm">Open directory</Link>
            <Link href="/app/store#merchant-directory" className="btn-secondary min-h-[44px] text-sm">Manage listing</Link>
          </div>
        }
      />
    </div>
  );
}
