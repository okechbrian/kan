import Link from "next/link";
import { EmptyPanel } from "../dashboard/EmptyPanel";
import { StatusBadge } from "../site/StatusBadge";

const CHANNELS = [
  { name: "Online store", state: "soon" as const },
  { name: "Social store", state: "soon" as const },
  { name: "Marketplace connector", state: "soon" as const },
  { name: "Discover merchants", state: "soon" as const },
];

export function ChannelsPanel() {
  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-black tracking-tight">Channels</h1>
          <StatusBadge state="soon" />
        </div>
        <p className="mt-2 text-sm text-ink/60">
          One catalogue, every place your customers find you.
        </p>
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

      <EmptyPanel
        title="Share your storefront"
        message="Publish your catalogue and copy the buyer link from Online store."
        state="now"
        action={
          <Link href="/app/store" className="btn-secondary text-sm">Manage catalogue</Link>
        }
      />

      <EmptyPanel
        title="Discover merchants"
        message="Browse the preview directory of shops on this device."
        state="soon"
        action={
          <Link href="/discover" className="btn-secondary text-sm">
            Open directory
          </Link>
        }
      />
    </div>
  );
}
