import Link from "next/link";
import { directoryFilters, MERCHANT_CATEGORIES, merchantHref } from "../../lib/channels/directory";
import type { readMerchantDirectory } from "../../lib/platform/merchant-directory";

type Filters = ReturnType<typeof directoryFilters>;
type Directory = Awaited<ReturnType<typeof readMerchantDirectory>>;

export function DirectoryView({ filters, directory }: { filters: Filters; directory: Directory | null }) {
  function pageHref(page: number) {
    const query = new URLSearchParams();
    if (filters.q) query.set("q", filters.q);
    if (filters.category) query.set("category", filters.category);
    if (filters.town) query.set("town", filters.town);
    if (page > 1) query.set("page", String(page));
    return "/discover" + (query.size ? "?" + query : "");
  }

  return (
    <div className="mt-6 space-y-6">
      <form action="/discover" className="card grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
        <label className="min-w-0 text-sm font-semibold">
          Shop name
          <input className="input mt-1 min-h-[44px] w-full" name="q" defaultValue={filters.q} maxLength={80} />
        </label>
        <label className="min-w-0 text-sm font-semibold">
          Category
          <select className="input mt-1 min-h-[44px] w-full" name="category" defaultValue={filters.category ?? ""}>
            <option value="">All categories</option>
            {Object.entries(MERCHANT_CATEGORIES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm font-semibold">
          Town
          <input className="input mt-1 min-h-[44px] w-full" name="town" defaultValue={filters.town} maxLength={60} />
        </label>
        <button className="btn-primary min-h-[44px] justify-center">Search shops</button>
      </form>
      {!directory && <p className="card p-4" role="status">The directory is temporarily unavailable. Try again shortly.</p>}
      {directory?.merchants.length === 0 && <p className="card p-4">No published shops match. Try another name, category or town.</p>}
      {directory && directory.merchants.length > 0 && <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {directory.merchants.map(merchant => <li key={merchant.slug} className="card flex min-w-0 flex-col gap-2 p-4">
          <h2 className="break-words text-lg font-bold">{merchant.name}</h2>
          <p className="break-words text-sm text-ink/75">{MERCHANT_CATEGORIES[merchant.category]} · {merchant.town}</p>
          <Link className="btn-secondary mt-auto min-h-[44px] self-start text-sm" href={merchantHref(merchant)}>
            View storefront
          </Link>
        </li>)}
      </ul>}
      {directory && (filters.page > 1 || directory.more) && <nav className="flex flex-wrap items-center gap-3" aria-label="Directory pages">
        {filters.page > 1 && <Link className="btn-secondary min-h-[44px]" href={pageHref(filters.page - 1)}>Previous</Link>}
        {directory.more && <Link className="btn-secondary min-h-[44px]" href={pageHref(filters.page + 1)}>Next</Link>}
      </nav>}
    </div>
  );
}
