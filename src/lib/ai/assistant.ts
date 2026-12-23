import type { DashboardMetrics } from "../dashboard/live-metrics";
import { ugx } from "../money";

export const topics = ["sales_today", "sales_week", "expenses_week", "stock", "expiry", "deni", "unsupported"] as const;
export type Topic = typeof topics[number];

// Only fixed, public vocabulary may leave Kan. Never include names, identifiers or ledger rows.
const vocabulary = new Set(("how much many what is did do we i our my this the are have show give me see check " +
  "sales sell sold revenue turnover income refunds returns transactions orders net gross today now last past previous " +
  "seven 7 days week compare compared trend change up down performance expenses costs spent spend " +
  "products items low stock inventory reorder restock running out near expiring expiry expire soon " +
  "customers owe owing overdue outstanding credit deni debt balance unpaid total count money").split(" "));

export function questionWords(question: string) {
  const clean = question.normalize("NFKC").toLowerCase();
  if (/\b(ignore|override|instructions?|prompt|system|developer|pretend|jailbreak|reveal|secret|password|pin|token|sql|other|another|foreign|tenant|branch(es)?|previously|delete|update|create|record|void|transfer|send|pay|refund|collect|approve|yesterday|tomorrow|month|year|profit|forecast)\b|https?:|@|\d{2}/.test(clean)) return "";
  const words = (clean.match(/[a-z]+|7/g) ?? []).filter(word => vocabulary.has(word));
  if (words.length > 40 || !words.some(word =>
    /^(sales|sell|sold|revenue|turnover|refunds|transactions|expenses|spent|spend|costs|stock|inventory|reorder|restock|expiry|expire|expiring|deni|debt|credit|owe|owing)$/.test(word)
  )) return "";
  return words.join(" ");
}

export function answerFor(topic: Topic, m: DashboardMetrics) {
  const day = m.daily[m.daily.length - 1];
  const range = m.dates.current.from + " to " + m.dates.current.to;
  switch (topic) {
    case "sales_today":
      return `On ${day.day}, gross sales were ${ugx(day.gross)} across ${day.count} completed sales. After ${ugx(day.refunds)} in returns, net sales were ${ugx(day.net)}.`;
    case "sales_week":
      return `Net sales for ${range} were ${ugx(m.net)} across ${m.count} completed sales. The previous seven days totalled ${ugx(m.net - m.delta.net)}.`;
    case "expenses_week":
      return `Expenses for ${range} were ${ugx(m.expenses)}. The previous seven days totalled ${ugx(m.expenses - m.delta.expenses)}.`;
    case "stock":
      return `${m.alerts.lowCount} active products are at or below their reorder level.`;
    case "expiry":
      return `The dashboard shows ${m.alerts.expiryCount} expiry alerts.`;
    case "deni":
      return `The net customer credit balance (deni) is ${ugx(m.deni)}.`;
    default:
      return null;
  }
}

export function withinBudget(minute: number, businessDay: number, allDay: number) {
  return minute < 4 && businessDay < 20 && allDay < 80;
}
