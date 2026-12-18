import { returnLineId } from "../commerce/sale-returns";
import type { SaleLine, StockMovement } from "../db";

export function returnReport(movements: readonly (Pick<StockMovement, "id" | "qty_delta" | "created_at" | "ref_id" | "reason"> & { type: string })[], lines: readonly SaleLine[]) {
  const originals = new Map(lines.map(line=>[line.id,line]));
  const returns = new Map<string,{id:string;created_at:string;total:number;cost:number;reason:string}>();
  for (const move of movements) {
    if (move.type !== "sale_return") continue;
    const lineId = returnLineId(move.id);
    const line = originals.get(lineId ?? "");
    if (!line || line.sale_id !== move.ref_id) continue;
    const id = move.id.slice(0,-line.id.length-1);
    const event = returns.get(id) ?? {id,created_at:move.created_at,total:0,cost:0,reason:move.reason};
    event.total += line.unit_price * move.qty_delta;
    event.cost += line.buying_price_snapshot * move.qty_delta;
    returns.set(id,event);
  }
  return Array.from(returns.values()).sort((a,b)=>b.created_at.localeCompare(a.created_at));
}
