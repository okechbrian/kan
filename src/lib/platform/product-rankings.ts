import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ugandaDate } from "../commerce/batch-ledger";
import { getServerDb } from "../server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { platformErrorResponse, sessionToken } from "./http";
import { PlatformService } from "./service";
import { branch, owner } from "./suppliers";

type ProductSales = { id: string; name: string; unit: string; net: bigint };

export async function productRankingResponse(request: Request, kind: "least" | "most") {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const shopId = new URL(request.url).searchParams.get("shop") ?? "";
    const now = new Date();
    const today = ugandaDate(now);
    const from = ugandaDate(new Date(now.getTime() - 7 * 86_400_000));
    const to = ugandaDate(new Date(now.getTime() - 86_400_000));
    const first = new Date(from + "T00:00:00+03:00");
    const end = new Date(today + "T00:00:00+03:00");
    const eligible = kind === "least"
      ? Prisma.sql`JOIN in_stock ON in_stock.product_id = product.id`
      : Prisma.empty;
    const order = kind === "least" ? Prisma.sql`net ASC` : Prisma.sql`net DESC`;
    const netUnits = kind === "most"
      ? Prisma.sql`AND COALESCE(sold.units, 0) > COALESCE(returned.units, 0)`
      : Prisma.empty;
    const products = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shopId);
      return tx.$queryRaw<ProductSales[]>`
        WITH in_stock AS (
          SELECT movement.product_id
          FROM "StockMovement" movement
          JOIN "Product" product ON product.id = movement.product_id AND product.shop_id = movement.shop_id
          WHERE movement.shop_id = ${shopId} AND product.active AND movement.created_at <= ${now}
          GROUP BY movement.product_id
          HAVING SUM(movement.qty_delta) > 0
        ), sold AS (
          SELECT line.product_id, SUM(line.qty) AS units
          FROM "SaleLine" line JOIN "Sale" sale ON sale.id = line.sale_id
          WHERE sale.shop_id = ${shopId} AND sale.status = 'completed'
            AND sale.created_at >= ${first} AND sale.created_at < ${end}
          GROUP BY line.product_id
        ), returned AS (
          SELECT line.product_id, SUM(movement.qty_delta) AS units
          FROM "StockMovement" movement
          JOIN "SaleLine" line ON line.id = substring(movement.id from '^ret:[^:]+:(.+)$')
            AND line.sale_id = movement.ref_id AND line.product_id = movement.product_id
          JOIN "Sale" sale ON sale.id = line.sale_id AND sale.shop_id = movement.shop_id
          WHERE movement.shop_id = ${shopId} AND movement.type = 'sale_return'
            AND movement.created_at >= ${first} AND movement.created_at < ${end}
          GROUP BY line.product_id
        )
        SELECT product.id, product.name, product.unit,
          (COALESCE(sold.units, 0) - COALESCE(returned.units, 0))::bigint AS net
        FROM "Product" product ${eligible}
        LEFT JOIN sold ON sold.product_id = product.id
        LEFT JOIN returned ON returned.product_id = product.id
        WHERE product.shop_id = ${shopId} AND product.active ${netUnits}
        ORDER BY ${order}, product.name ASC, product.id ASC
        LIMIT 5
      `;
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json({ from, to, products: products.map(row => ({ ...row, net: Number(row.net) })) },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return platformErrorResponse(error); }
}
