import { DirectoryView } from "../../components/channels/DirectoryView";
import { SiteFooter } from "../../components/site/SiteFooter";
import { SiteHeader } from "../../components/site/SiteHeader";
import { directoryFilters } from "../../lib/channels/directory";
import { readMerchantDirectory } from "../../lib/platform/merchant-directory";
import { getServerDb } from "../../lib/server-db";

export const metadata = { title: "Discover merchants" };
export const dynamic = "force-dynamic";

export default async function DiscoverPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const filters = directoryFilters(searchParams);
  const db = getServerDb();
  const directory = db ? await readMerchantDirectory(db, filters).catch(() => null) : null;
  return (
    <>
      <SiteHeader />
      <main className="section">
        <h1 className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">
          Discover merchants
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink/60">
          Find published storefronts by shop name, category or town.
        </p>
        <DirectoryView filters={filters} directory={directory} />
      </main>
      <SiteFooter />
    </>
  );
}
