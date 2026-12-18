import { NextResponse } from "next/server";
import { ugandaDate } from "../../../../lib/commerce/batch-ledger";
import { DEFAULT_EXPIRY_ALERT_DAYS } from "../../../../lib/commerce/inventory";
import { getServerDb } from "../../../../lib/server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";

export const dynamic = "force-dynamic";
type Lot = { id: string; name: string; unit: string; batch: string; expiry: Date; quantity: bigint };

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const shopId = new URL(request.url).searchParams.get("shop") ?? "";
    const now = new Date();
    const today = new Date(ugandaDate(now) + "T00:00:00Z");
    const until = new Date(today.getTime() + DEFAULT_EXPIRY_ALERT_DAYS * 86_400_000);
    const rows = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shopId);
      return tx.$queryRaw<Lot[]>`
        SELECT batch.id, product.name, product.unit, batch.batch_code AS batch,
          batch.expiry_date AS expiry, SUM(movement.qty_delta)::bigint AS quantity
        FROM "Batch" batch
        JOIN "Product" product ON product.id = batch.product_id AND product.shop_id = batch.shop_id
        JOIN "StockMovement" movement ON movement.batch_id = batch.id
          AND movement.product_id = batch.product_id AND movement.shop_id = batch.shop_id
        WHERE batch.shop_id = ${shopId} AND batch.ledger_tracked
          AND batch.expiry_date >= ${today} AND batch.expiry_date <= ${until}
          AND movement.created_at <= ${now}
        GROUP BY batch.id, product.name, product.unit
        HAVING SUM(movement.qty_delta) > 0
        ORDER BY batch.expiry_date ASC, product.name ASC, batch.id ASC
        LIMIT 25
      `;
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json({ events: rows.map(({ expiry, quantity, ...row }) => ({
      ...row, expiryDate: expiry.toISOString().slice(0, 10), quantity: Number(quantity),
    })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return platformErrorResponse(error); }
}
