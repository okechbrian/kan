import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";

export const dynamic = "force-dynamic";
type Exhausted = { productId: string; name: string; unit: string; posted: Date; after: bigint };

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const shopId = new URL(request.url).searchParams.get("shop") ?? "";
    const now = new Date();
    const start = new Date(now.getTime() - 14 * 86_400_000);
    const rows = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shopId);
      return tx.$queryRaw<Exhausted[]>`
        WITH activity AS (
          SELECT movement.product_id, movement.created_at, SUM(movement.qty_delta)::bigint AS delta
          FROM "StockMovement" movement
          JOIN "Product" product ON product.id = movement.product_id AND product.shop_id = movement.shop_id
          WHERE movement.shop_id = ${shopId} AND product.active
            AND movement.created_at >= ${start} AND movement.created_at <= ${now}
          GROUP BY movement.product_id, movement.created_at
        ), opening AS (
          SELECT movement.product_id, SUM(movement.qty_delta)::bigint AS quantity
          FROM "StockMovement" movement
          JOIN (SELECT DISTINCT product_id FROM activity) watched ON watched.product_id = movement.product_id
          WHERE movement.shop_id = ${shopId} AND movement.created_at < ${start}
          GROUP BY movement.product_id
        ), balances AS (
          SELECT activity.product_id, activity.created_at, activity.delta,
            (COALESCE(opening.quantity, 0) + SUM(activity.delta) OVER (
              PARTITION BY activity.product_id ORDER BY activity.created_at ROWS UNBOUNDED PRECEDING
            ))::bigint AS after
          FROM activity LEFT JOIN opening USING (product_id)
        )
        SELECT product.id AS "productId", product.name, product.unit, balances.created_at AS posted, balances.after
        FROM balances JOIN "Product" product ON product.id = balances.product_id
        WHERE balances.after <= 0 AND balances.after - balances.delta > 0
        ORDER BY balances.created_at DESC, product.id ASC
        LIMIT 25
      `;
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json({ events: rows.map(row => ({
      ...row, after: Number(row.after), id: row.productId + ":" + row.posted.toISOString(),
    })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return platformErrorResponse(error); }
}
