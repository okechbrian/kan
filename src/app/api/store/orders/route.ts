import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { CheckoutError, parseCheckout } from "../../../../lib/store/checkout";
import { placeStoreOrder } from "../../../../lib/platform/store-orders";
import { platformErrorResponse } from "../../../../lib/platform/http";

export const maxDuration = 60;

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const reject = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return reject("Request origin is not allowed.", 403);
    if (Number(request.headers.get("content-length")) > 12000) return reject("Cart too large.", 413);
    const text = await request.text();
    if (text.length > 12000) return reject("Cart too large.", 413);
    let body;
    try { body = JSON.parse(text); } catch { return reject("Invalid order request.", 400); }
    const db = getServerDb();
    if (!db || body?.slug === "demo-duuka") return reject("ordering_not_available", 503);
    const receipt = await placeStoreOrder(db, parseCheckout(body));
    return NextResponse.json(receipt, { status: 201, headers });
  } catch (error) {
    if (error instanceof CheckoutError) return reject(error.message, error.status);
    const response = platformErrorResponse(error);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}
