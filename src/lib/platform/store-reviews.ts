import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { hasContactDetails, parseFeedback, validReviewOrderId, validReviewProof } from "../store/reviews";
import { SYNC_TRANSACTION_OPTIONS, deviceIdentity } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { matchesBuyerReview } from "./review-key";
import { PlatformError, type SessionContext } from "./service";
import { branch, owner } from "./suppliers";

const eligibleOrder = { status: "delivered", sale: { status: "completed" } } satisfies Prisma.StoreOrderWhereInput;

const feedbackFields = {
  id: true, rating: true, comment: true, approved: true, public_consent: true,
  reviewed_at: true, withdrawn_at: true, created_at: true, revision: true,
} satisfies Prisma.ReviewSelect;

async function buyerOrder(tx: Prisma.TransactionClient, orderId: unknown, proof: unknown) {
  if (!validReviewOrderId(orderId) || !validReviewProof(proof)) return null;
  const order = await tx.storeOrder.findUnique({ where: { id: orderId }, select: {
    id: true, shop_id: true, checkout_hash: true, review_key_hash: true, status: true,
    sale: { select: { status: true } },
    shop: { select: { name: true, storefronts: { select: { brand_name: true }, take: 1 } } },
    review: { select: feedbackFields },
  } });
  return order?.checkout_hash && matchesBuyerReview(proof, order.review_key_hash) ? order : null;
}

export async function readBuyerFeedback(db: PrismaClient, orderId: string, proof: string) {
  const order = await buyerOrder(db, orderId, proof);
  if (!order) return null;
  return {
    shopName: order.shop.storefronts[0]?.brand_name || order.shop.name,
    eligible: order.status === "delivered" && order.sale?.status === "completed",
    closed: order.status === "cancelled" || order.sale?.status === "voided",
    review: order.review ? { rating: order.review.rating, comment: order.review.comment,
      publicConsent: order.review.public_consent, withdrawn: !!order.review.withdrawn_at } : null,
  };
}

export async function mutateBuyerFeedback(db: PrismaClient, input: unknown) {
  const { orderId, proof, action } = (input ?? {}) as Record<string, unknown>;
  if (action !== "submit" && action !== "withdraw") throw new PlatformError("Choose a feedback action.", 400);
  let submission: ReturnType<typeof parseFeedback> | null = null;
  try { if (action === "submit") submission = parseFeedback(input); }
  catch (error) { throw new PlatformError(error instanceof Error ? error.message : "Check your feedback.", 400); }
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const order = await buyerOrder(tx, orderId, proof);
        if (!order) throw new PlatformError("Feedback link not found.", 404);
        const existing = order.review;
        if (action === "withdraw") {
          if (!existing) throw new PlatformError("Feedback not found.", 404);
          if (!existing.withdrawn_at) {
            await tx.review.update({ where: { id: existing.id }, data: {
              approved: false, public_consent: false, rating: 0, comment: "", withdrawn_at: new Date(), revision: { increment: 1 },
            } });
          }
          return { state: "withdrawn" };
        }
        if (!submission) throw new PlatformError("Check your feedback.", 400);
        if (existing) {
          if (!existing.withdrawn_at && existing.rating === submission.rating && existing.comment === submission.comment &&
              existing.public_consent === submission.publicConsent) return { state: "received" };
          throw new PlatformError("This order already has feedback.", 409);
        }
        if (order.status !== "delivered" || order.sale?.status !== "completed") {
          throw new PlatformError("Feedback opens after the order is delivered.", 409);
        }
        await tx.review.create({ data: {
          id: randomUUID(), shop_id: order.shop_id, order_id: order.id,
          rating: submission.rating, comment: submission.comment, public_consent: submission.publicConsent,
        } });
        return { state: "received" };
      }, SYNC_TRANSACTION_OPTIONS);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (attempt >= 2 || (code !== "P2034" && code !== "P2002")) throw error;
    }
  }
}

export function readPublishedReviews(tx: Prisma.TransactionClient, shopId: string) {
  return tx.review.findMany({
    where: { shop_id: shopId, approved: true, public_consent: true, withdrawn_at: null, order: { ...eligibleOrder, shop_id: shopId } },
    take: 12, orderBy: [{ created_at: "desc" }, { id: "desc" }],
    select: { rating: true, comment: true },
  });
}

export async function readMerchantFeedback(db: PrismaClient, ctx: SessionContext, token: string, shopId: string, cursor: string | null) {
  return db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const scope = { shop_id: shopId, order: { shop_id: shopId } };
    if (cursor && !await tx.review.findFirst({ where: { ...scope, id: cursor }, select: { id: true } })) {
      throw new PlatformError("Feedback not found.", 404);
    }
    const rows = await tx.review.findMany({
      where: scope, orderBy: [{ created_at: "desc" }, { id: "desc" }], take: 26,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { ...feedbackFields, order_id: true, order: { select: { status: true, sale: { select: { status: true } } } } },
    });
    return {
      reviews: rows.slice(0, 25).map(({ order, ...row }) => ({
        ...row, eligible: order?.status === "delivered" && order.sale?.status === "completed",
      })),
      next: rows.length > 25 ? rows[24].id : null,
    };
  }, SYNC_TRANSACTION_OPTIONS);
}

export async function moderateFeedback(db: PrismaClient, ctx: SessionContext, token: string, deviceToken: string, input: unknown) {
  const { shopId, reviewId, revision, action, actor } = (input ?? {}) as Record<string, unknown>;
  if (typeof shopId !== "string" || !shopId || shopId.length > 128 ||
      typeof reviewId !== "string" || !/^[a-f0-9-]{36}$/.test(reviewId) ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 ||
      (action !== "approve" && action !== "hide")) throw new PlatformError("Invalid moderation request.", 400);
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, token);
    await branch(tx, ctx, shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (device?.shopId !== shopId || device.businessId !== ctx.businessId) throw new PlatformError("Use the paired branch till.", 403);
    const auth = await authenticateTillActor(tx, device, actor);
    if (!auth.ok) return { denied: auth };
    if (auth.actor.role !== "owner") throw new PlatformError("Owner PIN required.", 403);
    const row = await tx.review.findFirst({
      where: { id: reviewId, shop_id: shopId, order: { shop_id: shopId } },
      select: { ...feedbackFields, order: { select: { status: true, sale: { select: { status: true } } } } },
    });
    if (!row) throw new PlatformError("Feedback not found.", 404);
    if (row.withdrawn_at || row.revision !== revision) throw new PlatformError("Feedback changed. Refresh and try again.", 409);
    const approved = action === "approve";
    if (approved && (!row.public_consent || row.order?.status !== "delivered" || row.order.sale?.status !== "completed" || hasContactDetails(row.comment))) {
      throw new PlatformError("This feedback is private or no longer eligible for publication.", 409);
    }
    await tx.review.update({ where: { id: reviewId }, data: { approved, reviewed_at: new Date(), revision: { increment: 1 } } });
    await tx.auditEvent.create({ data: {
      id: randomUUID(), business_id: ctx.businessId, account_id: ctx.accountId, action: "store-review." + action,
      target_type: "store_review", target_id: reviewId, metadata: JSON.stringify({ shopId, revision: revision + 1 }),
    } });
    return { approved };
  }, SYNC_TRANSACTION_OPTIONS);
  if ("denied" in result && result.denied) throw new PlatformError(result.denied.error, result.denied.status);
  return { approved: result.approved };
}
