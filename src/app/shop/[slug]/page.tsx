import { notFound } from "next/navigation";
import Image from "next/image";
import { getServerDb } from "../../../lib/server-db";
import { readPublicStorefront } from "../../../lib/platform/storefront";
import { CheckoutCart } from "../../../components/store/CheckoutCart";
import { STORE_ACCENTS, isStoreAccent } from "../../../lib/store/branding";
import { sharedStorePath, sharedStoreSource } from "../../../lib/channels/social";
import { ShareStoreLink } from "../../../components/store/ShareStoreLink";

export const metadata = { title: "Storefront" };
export const dynamic = "force-dynamic";

export default async function StorefrontPage({ params, searchParams }: {
  params: { slug: string };
  searchParams: { via?: string | string[]; product?: string | string[] };
}) {
  const db = getServerDb();
  const demo = params.slug === "demo-duuka";
  const store = demo
    ? { name: "Kan storefront preview", products: [], canonicalSlug: params.slug, logo: "", description: "", accent: "kan", reviews: [] }
    : db && await readPublicStorefront(db, params.slug);
  if (!store) notFound();
  const accent = STORE_ACCENTS[isStoreAccent(store.accent) ? store.accent : "kan"];
  const requested = searchParams.product;
  const featured = store.products.find(product => product.id === requested);
  const products = featured ? [featured, ...store.products.filter(product => product.id !== featured.id)] : store.products;
  const source = Array.isArray(requested) ? undefined : sharedStoreSource(searchParams.via, requested, !!featured);

  return (
    <div className="min-h-screen bg-cream">
      <header className={`border-b-4 ${accent.background} ${accent.border}`}>
        <div className="mx-auto flex max-w-4xl items-start gap-4 px-4 py-7">
          {store.logo && <Image unoptimized src={store.logo} alt={store.name + " logo"} width={72} height={72} className="h-[72px] w-[72px] shrink-0 rounded-xl bg-white object-contain" />}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-navy/75">Store catalogue</p>
            <h1 className="mt-1 break-words text-3xl font-bold text-navy">{store.name}</h1>
            {store.description && <p className="mt-2 max-w-prose whitespace-pre-line break-words text-sm text-navy/80">{store.description}</p>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        <p className="mb-6 text-sm text-navy/75">
          {demo ? "Open a shop's shared link to see its available products." : "Add products to your cart and send an order request to the shop."}
        </p>
        {!demo && <div className="mb-4"><ShareStoreLink path={sharedStorePath(store.canonicalSlug)} label="Copy catalogue link" /></div>}
        {requested !== undefined && !featured && <p className="mb-4 text-sm" role="status">The shared product is currently unavailable.</p>}
        {products.length ? (
          <CheckoutCart slug={store.canonicalSlug} products={products} source={source} />
        ) : <p className="card p-4 text-navy">There are no products available to browse right now.</p>}
        {!!store.reviews.length && <section className="mt-8 space-y-3">
          <h2 className="text-xl font-bold text-navy">Recent verified reviews</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {store.reviews.map((review, index) => <li key={index} className="card space-y-1 p-4">
              <p className="font-bold">{review.rating} out of 5</p>
              {review.comment && <p className="whitespace-pre-line break-words text-sm">{review.comment}</p>}
            </li>)}
          </ul>
        </section>}
      </main>
    </div>
  );
}
