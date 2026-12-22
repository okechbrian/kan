import { documentText, type CustomerDocument } from "../commerce/customer-document";

const INIT = [0x1b, 0x40];
const CUT = [0x1d, 0x56, 0x42, 0x00];
export const ESC_POS_LINE_FEED = 0x0a;

// Conservative 80 mm text profile. Only this module may emit control bytes.
function wrap(line: string) {
  let rest = line.replace(/×/g, "x").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^ -~]/g, "?");
  const rows: string[] = [];
  while (rest.length > 42) {
    const space = rest.lastIndexOf(" ", 42);
    const end = space > 0 ? space : 42;
    rows.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  return [...rows, rest];
}

export function receiptBytes(lines: string[]): Uint8Array {
  const text = lines.flatMap(wrap).join("\n") + "\n\n\n";
  const body = new TextEncoder().encode(text);
  const result = new Uint8Array(INIT.length + body.length + CUT.length);
  result.set(INIT);
  result.set(body, INIT.length);
  result.set(CUT, INIT.length + body.length);
  return result;
}

export function thermalReceipt(doc: CustomerDocument) {
  if (doc.kind !== "receipt") throw new Error("Select a sales receipt.");
  return receiptBytes(documentText(doc).split("\n"));
}

export function printableReceipt(lines: string[]) {
  return lines.join("\n");
}
