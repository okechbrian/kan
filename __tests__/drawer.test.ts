import { expect, it, vi } from "vitest";
import { authorizeDrawer, cashEligible } from "../src/lib/hardware/drawer";
import { pulseDrawer } from "../src/lib/hardware/usb-printer";

it("requires balanced tenders with positive cash", () => {
  const cash = {method: "cash", amount: 2000};
  const credit = {method: "credit", amount: 3000};
  expect(cashEligible(2000, [cash])).toBe(true);
  expect(cashEligible(5000, [cash, credit])).toBe(true);
  expect(cashEligible(3000, [credit, {...cash, amount: 0}])).toBe(false);
  expect(cashEligible(3000, [credit])).toBe(false);
  for (const method of ["mtn_momo","airtel_money"]) {
    expect(cashEligible(2000, [{...cash, method}])).toBe(false);
  }
  expect(cashEligible(4000, [cash, credit])).toBe(false);
  expect(cashEligible(1000, [cash, {...credit, amount: -1000}])).toBe(false);
});

function fixture() {
  const device = {
    configuration: {interfaces: [{interfaceNumber: 1, alternate: {interfaceClass: 7,
      endpoints: [{direction: "out", type: "bulk", endpointNumber: 3}]}}]},
    open: vi.fn(), close: vi.fn(), claimInterface: vi.fn(), releaseInterface: vi.fn(),
    selectConfiguration: vi.fn(), transferOut: vi.fn(async () => ({status:"ok",bytesWritten:5}))
  };
  return {device, usb: {requestDevice: vi.fn(async () => device)}};
}

it("checks authorization after selection and sends only one drawer pulse", async () => {
  const {device,usb} = fixture();
  await pulseDrawer(usb, async () => {
    expect(device.claimInterface).toHaveBeenCalledWith(1);
    return true;
  });
  expect(device.transferOut).toHaveBeenCalledOnce();
  expect(device.transferOut).toHaveBeenCalledWith(3, new Uint8Array([27,112,0,50,250]));
  expect(device.close).toHaveBeenCalledOnce();
});

it("sends nothing if access changed while choosing a printer", async () => {
  const {device,usb} = fixture();
  await expect(pulseDrawer(usb, async () => false)).rejects.toThrow(/authorized/);
  expect(device.transferOut).not.toHaveBeenCalled();
  expect(device.releaseInterface).toHaveBeenCalledOnce();
});

it("never retries a partial pulse or suggests printing to recover", async () => {
  const {device,usb} = fixture();
  device.transferOut.mockResolvedValueOnce({status:"ok",bytesWritten:2});
  await expect(pulseDrawer(usb, async () => true)).rejects.toThrow(/Check the drawer/);
  expect(device.transferOut).toHaveBeenCalledOnce();
  await expect(pulseDrawer(undefined, async () => true)).rejects.toThrow(/USB/);
});

const auth = vi.hoisted(() => ({
  session: vi.fn(), sale: vi.fn(), shift: vi.fn(), tenders: vi.fn()
}));
vi.mock("../src/lib/session", () => ({getCurrentUser: auth.session, requireOpenShift: auth.shift}));
vi.mock("../src/lib/db", () => ({db: {
  sales: {get: auth.sale},
  tenders: {where: () => ({equals: () => ({toArray: auth.tenders})})}
}}));

it("binds a completed sale to the active cashier, branch and shift", async () => {
  const scope = {userId:"cashier", shopId:"branch"};
  const sale = {shop_id:"branch", user_id:"cashier", id:"sale", shift_id:"shift", total:5000, status:"completed"};
  const request = {...scope, saleId:"sale"};
  auth.session.mockResolvedValue({...scope, role:"attendant"});
  auth.sale.mockResolvedValue(sale);
  auth.tenders.mockResolvedValue([{method:"cash",amount:5000}]);
  expect(await authorizeDrawer(request)).toBe(true);
  expect(auth.shift).toHaveBeenCalledWith("branch","shift","cashier");
  expect(await authorizeDrawer({...scope, pin:"5678"})).toBe(false);
  for (const change of [{status:"voided"}, {shop_id:"other"}, {user_id:"other"}]) {
    auth.sale.mockResolvedValueOnce({...sale,...change});
    expect(await authorizeDrawer(request)).toBe(false);
  }
  auth.shift.mockRejectedValueOnce(new Error("Till is not open"));
  await expect(authorizeDrawer(request)).rejects.toThrow("Till is not open");
  auth.session.mockResolvedValueOnce(null);
  expect(await authorizeDrawer(request)).toBe(false);
});
