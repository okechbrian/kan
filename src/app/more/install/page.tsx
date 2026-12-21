import { InstallControls } from "../../../components/pwa/ServiceWorkerRegister";
import Link from "next/link";
import { StatusBadge } from "../../../components/site/StatusBadge";

export const metadata = { title: "Install Kan" };

export default function InstallPage() {
  return (
    <main className="mx-auto min-h-screen max-w-[420px] bg-cream p-4 pb-20">
      <header className="mb-5 flex items-center gap-3">
        <Link href="/more" className="min-h-11 text-sm font-semibold text-kan">
          ← More
        </Link>
        <h1 className="text-lg font-bold">Install Kan</h1>
      </header>
      <div className="space-y-4">
        <section className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Web app (PWA)</h2>
            <StatusBadge state="now" />
          </div>
          <p className="mt-2 text-sm leading-relaxed text-ink/60">
            Connect your branch online first. On Android or desktop, choose Install Kan or
            use the browser menu. On iPhone, open Safari and choose Share → Add to Home Screen.
            Open the installed app online and check your branch before disconnecting.
          </p>
          <InstallControls />
          <Link href="/pos" className="btn-secondary mt-4 text-sm">
            Open the till
          </Link>
        </section>
        <section className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Android and iOS apps</h2>
            <StatusBadge state="soon" />
          </div>
          <p className="mt-2 text-sm leading-relaxed text-ink/60">
            Native apps need store accounts and signing. Until then, the PWA gives you
            the same offline till without an installation file.
          </p>
        </section>
        <section className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Windows desktop</h2>
            <StatusBadge state="soon" />
          </div>
          <p className="mt-2 text-sm leading-relaxed text-ink/60">
            A signed installer is planned. The browser version works on Windows today.
          </p>
        </section>
        <section className="card">
          <h2 className="text-base font-bold">Offline safety</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink/60">
            Clearing browser data deletes the shop books on that device until backup or
            sync exists. Export a JSON backup regularly from the till. If an update fails, reconnect and check again. If the books are missing, use Restore backup on an empty till, then unlock with the saved PIN.
          </p>
          <Link href="/offline" className="btn-secondary mt-4 text-sm">
            See the offline page
          </Link>
        </section>
      </div>
    </main>
  );
}
