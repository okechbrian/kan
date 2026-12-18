import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const shopId = new URL(request.url).searchParams.get("shop") ?? "";
    const orders = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shopId);
      // Every accepted checkout is a durable event. Its primary key is also the idempotency key.
      return tx.storeOrder.findMany({
        where: { shop_id: shopId, checkout_hash: { not: null } },
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 25,
        select: { id: true, created_at: true, total: true },
      });
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json({ orders }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return platformErrorResponse(error);
  }
}
