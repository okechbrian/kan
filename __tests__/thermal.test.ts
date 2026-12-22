import { expect, it, vi } from "vitest";
import { thermalReceipt, receiptBytes } from "../src/lib/hardware/escpos";
import { sendToPrinter } from "../src/lib/hardware/usb-printer";

const doc = {
  kind: "receipt" as const, id: "sale-1", shop: "Shop", date: "2026-01-02T22:00:00Z",
  lines: [{name: "Sugar", qty: 2, unitPrice: 5000}], deliveryFee: 1000, total: 11000,
  tenders: [{method: "cash", amount: 6000}, {method: "credit", amount: 5000}],
  status: "voided", customer: "Test", note: "Thank you"
};

it("prints the original balanced receipt with Kampala time and void status", () => {
  const text = new TextDecoder().decode(thermalReceipt(doc));
  for (const part of ["3 Jan 2026", "01:00", "VOIDED", "Customer: Test", "Sugar x 2", "Delivery fee: UGX 1,000",
    "Total: UGX 11,000", "Cash: UGX 6,000", "Credit (deni): UGX 5,000", "Thank you"]) expect(text).toContain(part);
  expect(() => thermalReceipt({...doc, total: 0})).toThrow(/balance/);
  expect(() => thermalReceipt({...doc, tenders: []})).toThrow(/balance/);
  expect(() => thermalReceipt({...doc, kind: "invoice"})).toThrow();
});

it("keeps controls out of the payload and wraps long labels", () => {
  const bytes = receiptBytes(["A".repeat(123), "\x1bp\x00\x1dV\n\x07"]);
  const body = new TextDecoder().decode(bytes.slice(2,-4));
  expect(body).toMatch(/^[ -~\n]+$/);
  expect(body.split("\n").every(line => line.length <= 42)).toBe(true);
  expect(body.replace(/[^A]/g, "")).toHaveLength(123);
});

function fixture() {
  const printer = {
    configuration: {interfaces: [{interfaceNumber: 3, alternate: {interfaceClass: 7,
      endpoints: [{direction: "out", type: "bulk", endpointNumber: 2}]}}]},
    open: vi.fn(), close: vi.fn(), claimInterface: vi.fn(), releaseInterface: vi.fn(),
    selectConfiguration: vi.fn(), transferOut: vi.fn(async () => ({status:"ok",bytesWritten:3}))
  };
  return { printer, usb: {requestDevice: vi.fn(async () => printer)} };
}

it("requests a printer, sends once and releases it", async () => {
  const {printer,usb} = fixture();
  const data = new Uint8Array([1,2,3]);
  await sendToPrinter(usb,data);
  expect(usb.requestDevice).toHaveBeenCalledWith({filters:[{classCode:7}]});
  expect(printer.claimInterface).toHaveBeenCalledWith(3);
  expect(printer.transferOut).toHaveBeenCalledWith(2,data);
  expect(printer.releaseInterface).toHaveBeenCalledWith(3);
  expect(printer.close).toHaveBeenCalledOnce();
});

it("refuses non-printer interfaces", async () => {
  const {printer,usb} = fixture();
  printer.configuration.interfaces[0].alternate.interfaceClass = 3;
  await expect(sendToPrinter(usb,new Uint8Array(3))).rejects.toThrow();
  expect(printer.transferOut).not.toHaveBeenCalled();
  expect(printer.close).toHaveBeenCalledOnce();
});

it.each(["partial","disconnect","stall"])("does not retry a %s transfer", async mode => {
  const {printer,usb} = fixture();
  if (mode === "disconnect") printer.transferOut.mockRejectedValueOnce(new Error());
  else printer.transferOut.mockResolvedValueOnce({status:mode === "stall" ? "stall" : "ok",bytesWritten:1});
  await expect(sendToPrinter(usb,new Uint8Array(3))).rejects.toThrow(/paper/);
  expect(printer.transferOut).toHaveBeenCalledOnce();
  expect(printer.releaseInterface).toHaveBeenCalledOnce();
  expect(printer.close).toHaveBeenCalledOnce();
});

it("rechecks access before sending and releases a cancelled job", async () => {
  const {printer,usb} = fixture();
  await expect(sendToPrinter(usb,new Uint8Array(3),async () => false)).rejects.toThrow(/Reopen/);
  expect(printer.transferOut).not.toHaveBeenCalled();
  expect(printer.releaseInterface).toHaveBeenCalledOnce();
});

it("offers the system print fallback without USB", async () => {
  await expect(sendToPrinter(undefined,new Uint8Array(3))).rejects.toThrow(/system printing/);
});
