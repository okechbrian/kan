import { notFound } from "next/navigation";
import { getServerDb } from "../../../lib/server-db";
import { readPublicStorefront } from "../../../lib/platform/storefront";
import { ugx } from "../../../lib/money";

export const metadata = { title: "Storefront" };
export const dynamic = "force-dynamic";

export default async function StorefrontPage({ params }: { params: { slug: string } }) {
  const db = getServerDb();
  const demo = params.slug === "demo-duuka";
  const store = demo
    ? { name: "Kan storefront preview", products: [] }
    : db && await readPublicStorefront(db, params.slug);
  if (!store) notFound();

  return (
    <div className="min-h-screen bg-cream">
      <header className="border-b border-navy/15 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-7">
          <p className="text-sm font-semibold text-navy/75">Store catalogue</p>
          <h1 className="mt-1 break-words text-3xl font-bold text-navy">{store.name}</h1>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        <p className="mb-6 text-sm text-navy/75">
          {demo ? "Open a shop's shared link to see its available products." : "Online ordering is coming soon."}
        </p>
        {store.products.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {store.products.map((product, index) => (
              <li key={index} className="card flex flex-col gap-2 p-4">
                <h2 className="break-words text-lg font-bold text-navy">{product.name}</h2>
                {product.variant && <p className="break-words text-sm text-navy/75">{product.variant}</p>}
                <p className="mt-auto break-words text-lg font-bold text-navy">{ugx(product.price)}</p>
                <p className="break-words text-sm text-navy/75">Per {product.unit}</p>
              </li>
            ))}
          </ul>
        ) : <p className="card p-4 text-navy">There are no products available to browse right now.</p>}
      </main>
    </div>
  );
}