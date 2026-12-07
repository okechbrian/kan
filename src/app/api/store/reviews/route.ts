import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { platformErrorResponse } from "../../../../lib/platform/http";
import { mutateBuyerFeedback } from "../../../../lib/platform/store-reviews";

export const maxDuration = 60;

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const reject = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return reject("Request origin is not allowed.", 403);
    if (Number(request.headers.get("content-length")) > 5000) return reject("Feedback is too large.", 413);
    const text = await request.text();
    if (text.length > 5000) return reject("Feedback is too large.", 413);
    let body;
    try { body = JSON.parse(text); } catch { return reject("Invalid feedback request.", 400); }
    const db = getServerDb();
    if (!db) return reject("Feedback is temporarily unavailable.", 503);
    return NextResponse.json(await mutateBuyerFeedback(db, body), { headers });
  } catch (error) {
    const response = platformErrorResponse(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}
