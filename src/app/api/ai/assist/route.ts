import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { answerFor, questionWords, withinBudget } from "../../../../lib/ai/assistant";
import { classify } from "../../../../lib/ai/groq";
import { guardQuestion, SAFE_FALLBACK } from "../../../../lib/ai/guard";
import { readCloudDashboard } from "../../../../lib/dashboard/cloud";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";
import { getServerDb } from "../../../../lib/server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { authenticateTillActor } from "../../../../lib/till-auth";

const headers = { "Cache-Control": "private, no-store" };
const reply = (answer: string, status: number) => NextResponse.json({answer}, {status, headers});
const unsupported = "Ask about today’s sales, seven-day sales or expenses, low stock, expiry or deni. I cannot change records.";

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if ((origin && origin !== new URL(request.url).origin) || !request.headers.get("content-type")?.startsWith("application/json"))
      throw new PlatformError("forbidden",403);
    if (Number(request.headers.get("content-length")) > 4096) throw new PlatformError("invalid_body",413);
    const body = await request.json().catch(() => null);
    if (!body || typeof body.question !== "string" || body.question.length > 320 || typeof body.shop !== "string" || !body.shop ||
        body.shop.length > 128 || Object.keys(body).some(k => !["shop","actor","question"].includes(k)))
      throw new PlatformError("invalid_body",400);
    const check = guardQuestion(body.question);
    if (!check.allowed) {
      if (check.reason === "crisis") return reply("Please contact local emergency services or someone you trust for help.",200);
      throw new PlatformError(check.reason,400);
    }
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    if (actor.role !== "owner") throw new PlatformError("forbidden",403);
    const words = questionWords(body.question);
    if (!words) return reply(unsupported,422);
    const key = process.env.GROQ_API_KEY?.trim();
    if (!key) return reply(SAFE_FALLBACK,503);
    const db = getServerDb()!;
    const denied = await db.$transaction(async tx => {
      await owner(tx,actor,token!);
      await branch(tx,actor,body.shop);
      const subscription = await tx.subscription.findUnique({where:{business_id:actor.businessId}});
      if (subscription?.plan !== "enterprise" || !(
        (subscription.status === "active" && (!subscription.current_period_end || subscription.current_period_end > new Date())) ||
        (subscription.status === "trialing" && subscription.trial_ends_at && subscription.trial_ends_at > new Date())
      )) throw new PlatformError("enterprise_required",403);
      // Serialize reservations across serverless instances. Never hold a transaction during inference.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(510001)`;
      const auth = await authenticateTillActor(tx,{businessId:actor.businessId,shopId:body.shop},body.actor);
      if (!auth.ok) return auth.status;
      if (auth.actor.role !== "owner") return 403;
      const action = "ai.request";
      const since = (ms: number) => ({action,created_at:{gte:new Date(Date.now()-ms)}});
      const day = since(86400000);
      const minute = await tx.auditEvent.count({where:since(60000)});
      const businessDay = await tx.auditEvent.count({where:{...day,business_id:actor.businessId}});
      const allDay = await tx.auditEvent.count({where:day});
      if (!withinBudget(minute,businessDay,allDay)) return 429;
      await tx.auditEvent.create({data:{id:randomUUID(),business_id:actor.businessId,account_id:actor.accountId,
        action,target_type:"shop",target_id:body.shop}});
      return null;
    },{...SYNC_TRANSACTION_OPTIONS, isolationLevel:"ReadCommitted"});
    if (denied) throw new PlatformError(denied === 429 ? "limit_reached" : "owner_pin_required",denied);
    const topic = await classify(words,key).catch(() => null);
    if (!topic) return reply("The AI service is unavailable. Use Reports to check your figures.",503);
    if (topic === "unsupported") return reply(unsupported,422);
    // Recheck cloud session and branch scope after the provider returns.
    const snapshot = await readCloudDashboard(actor,token!,body.shop);
    const answer = answerFor(topic,snapshot.metrics);
    return NextResponse.json({answer,shop:snapshot.branch.id,branch:snapshot.branch.name,asOf:snapshot.updatedAt}, {headers});
  } catch (error) {
    const response = platformErrorResponse(error);
    response.headers.set("Cache-Control",headers["Cache-Control"]);
    return response;
  }
}
