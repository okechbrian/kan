import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const query = new URL(request.url).searchParams;
    const shopId = query.get("shop") ?? "";
    const shiftId = query.get("shift");
    const reports = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shopId);
      return tx.shift.findMany({
        where: { shop_id: shopId, status: "closed", closed_at: { not: null }, ...(shiftId && { id: shiftId }) },
        select: { id: true, opened_at: true, closed_at: true, opening_float: true,
          expected_cash: true, counted_cash: true, variance: true },
        orderBy: [{ closed_at: "desc" }, { id: "desc" }],
        take: shiftId ? 1 : 25,
      });
    }, SYNC_TRANSACTION_OPTIONS);
    if (shiftId && !reports.length) throw new PlatformError("closed_shift_not_found", 404);
    return NextResponse.json({ reports }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return platformErrorResponse(error); }
}
