import { pricingMoney, pricingText } from "./pricing";

export const refundMethods = ["cash", "mtn_momo", "airtel_money", "credit", "collected_credit_cash"] as const;
export type RefundMethod = typeof refundMethods[number];
export const returnAction = "sale.return";
export const returnPrefix = "ret:";

export function returnLineId(id: string) {
  return /^ret:[^:]+:(.+)$/.exec(id)?.[1];
}

export function parseReturn(input: Record<string, unknown>) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid return command");
  const reference = (value: unknown) => pricingText(value, 160);
  const id = reference(input.id);
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error("Invalid return command ID");
  if (input.received !== true) throw new Error("Confirm physical receipt of the goods");
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 100) throw new Error("Select original sale lines");
  const lines = input.lines.map(line => {
    if (!line || typeof line !== "object") throw new Error("Invalid original line");
    const qty = pricingMoney(line.qty);
    if (!qty) throw new Error("Return quantity must be positive");
    return { lineId: reference(line.lineId), qty };
  }).sort((a, b) => a.lineId.localeCompare(b.lineId));
  if (new Set(lines.map(line => line.lineId)).size !== lines.length) throw new Error("Duplicate original line");
  const refunds = Object.fromEntries(refundMethods.map(method => [method, pricingMoney((input.refunds as Record<string,unknown>)?.[method] ?? 0)])) as Record<RefundMethod,number>;
  const externalReference = input.externalReference ? reference(input.externalReference) : "";
  if ((refunds.mtn_momo || refunds.airtel_money) && (!externalReference || input.externalConfirmed !== true)) throw new Error("Confirm the external MoMo refund and enter its reference");
  if ((refunds.credit || refunds.collected_credit_cash) && input.creditReviewed !== true) throw new Error("Review the original credit and customer collections");
  const cash = pricingMoney(refunds.cash + refunds.collected_credit_cash);
  return { id, shopId: reference(input.shopId), saleId: reference(input.saleId), reason: pricingText(input.reason), lines, refunds, externalReference, cash, shiftId: cash ? reference(input.shiftId) : null };
}

type Command = ReturnType<typeof parseReturn>;
type OriginalLine = { id:string; qty:number; unit_price:number; product_id:string; batch_id?:string|null; buying_price_snapshot:number };
type History = Pick<Command, "lines" | "refunds" | "externalReference">;
export function reconcileReturn(command: Command, originals: OriginalLine[], tenders: {method:string;amount:number}[], history: History[], balance: number) {
  const slices = command.lines.map(({lineId,qty}) => {
    const line = originals.find(item => item.id === lineId);
    const returned = history.flatMap(event => event.lines).filter(item => item.lineId === lineId).reduce((sum,item) => sum + item.qty, 0);
    if (!line || qty > line.qty - returned) throw new Error("Quantity exceeds the remaining original line");
    return { line, qty };
  });
  const total = pricingMoney(slices.reduce((sum, item) => sum + item.line.unit_price * item.qty, 0));
  if (Object.values(command.refunds).reduce((sum, amount) => sum + amount, 0) !== total) throw new Error("Refund allocation must equal the returned value");
  for (const method of refundMethods.filter(method => method !== "collected_credit_cash")) {
    const available = tenders.filter(tender => tender.method === method).reduce((sum,tender) => sum + tender.amount,0);
    const used = (event: History) => event.refunds[method] + (method === "credit" ? event.refunds.collected_credit_cash : 0);
    if (history.reduce((sum,event) => sum + used(event), used(command)) > available) throw new Error("Refund exceeds the remaining original " + method + " tender");
  }
  if (command.refunds.credit > Math.max(0, balance)) throw new Error("Deni reduction exceeds the current customer balance");
  if (command.externalReference && history.some(event => event.externalReference === command.externalReference)) throw new Error("External refund reference already recorded");
  return { slices, total };
}
