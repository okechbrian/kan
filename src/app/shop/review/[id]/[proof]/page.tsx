import { notFound } from "next/navigation";
import { getServerDb } from "../../../../../lib/server-db";
import { readBuyerFeedback } from "../../../../../lib/platform/store-reviews";
import { BuyerFeedback } from "../../../../../components/store/BuyerFeedback";

export const dynamic = "force-dynamic";
export const metadata = { title: "Order feedback", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function ReviewPage({ params }: { params: { id: string; proof: string } }) {
  const db = getServerDb();
  const feedback = db && await readBuyerFeedback(db, params.id, params.proof);
  if (!feedback) notFound();

  return <main className="min-h-screen bg-cream px-4 py-8 text-navy">
    <section className="card mx-auto max-w-md space-y-5 p-5">
      <header>
        <p className="text-sm font-semibold">Order feedback</p>
        <h1 className="break-words text-2xl font-bold">{feedback.shopName}</h1>
      </header>
      <BuyerFeedback orderId={params.id} proof={params.proof} eligible={feedback.eligible} closed={feedback.closed} initial={feedback.review} />
    </section>
  </main>;
}
