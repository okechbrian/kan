import { describe, expect, it, vi } from "vitest";
import { emptyBranchTotals, totalBranches, ugandaBusinessDay } from "../src/lib/branch-overview";
import { readBranchOverview } from "../src/lib/platform/branch-overview";

describe("owner branch overview", () => {
  it("uses Uganda midnight inclusively and the next midnight exclusively", () => {
    expect(ugandaBusinessDay(new Date("2026-11-29T21:00:00Z"))).toEqual({ day: "2026-11-30", start: new Date("2026-11-29T21:00:00Z"), end: new Date("2026-11-30T21:00:00Z") });
    expect(ugandaBusinessDay(new Date("2026-11-29T20:59:59Z")).day).toBe("2026-11-29");
  });
  it("sums branch and split tender money exactly, including an empty branch", () => {
    const a = { ...emptyBranchTotals(), id: "a", name: "A", sales_total: 15000, sale_count: 2, cash: 5000, mtn_momo: 3000, airtel_money: 2000, credit: 5000, open_shifts: 1 };
    const b = { ...emptyBranchTotals(), id: "b", name: "B", sales_total: 7000, sale_count: 1, cash: 7000 };
    expect(totalBranches([a,b,{ ...emptyBranchTotals(), id:"c",name:"C" }])).toEqual({ sales_total:22000,sale_count:3,cash:12000,mtn_momo:3000,airtel_money:2000,credit:5000,open_shifts:1 });
    expect(() => totalBranches([{ ...a,cash:5001 }])).toThrow("balance");
    expect(() => totalBranches([{ ...a,sales_total:Number.MAX_SAFE_INTEGER+1 }])).toThrow();
  });
  function fixture(role="owner") {
    const tx = { session:{findUnique:vi.fn().mockResolvedValue({account_id:"owner",expires_at:new Date("2099-01-01")})}, account:{findUnique:vi.fn().mockResolvedValue({id:"owner",business_id:"business-a",role,active:true})}, business:{findUnique:vi.fn().mockResolvedValue({id:"business-a",name:"A"})},shop:{findMany:vi.fn().mockResolvedValue([{id:"shop-a",name:"A"},{id:"shop-b",name:"B"}])},sale:{groupBy:vi.fn().mockResolvedValue([{shop_id:"shop-a",_sum:{total:15000},_count:{_all:2}}])}, shift:{groupBy:vi.fn().mockResolvedValue([])},$queryRaw:vi.fn().mockResolvedValue([{shop_id:"shop-a",method:"cash",amount:BigInt(10000)},{shop_id:"shop-a",method:"credit",amount:BigInt(5000)}]) };
    const db = {$transaction:vi.fn(async work=>work(tx))};
    return {tx,db};
  }
  it("scopes every aggregate to authorized active branches in one snapshot",async()=>{
    const {tx,db}=fixture();
    const result=await readBranchOverview(db as any,"session",null,new Date("2026-11-30T08:00Z"));
    expect(result.totals.sales_total).toBe(15000);expect(result.branches[1].sales_total).toBe(0);
    expect(tx.shop.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{business_id:"business-a",active:true}}));
    expect(tx.sale.groupBy).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({shop_id:{in:["shop-a","shop-b"]},status:"completed",created_at:{gte:new Date("2026-11-29T21:00Z"),lt:new Date("2026-11-30T21:00Z")}})}));
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),expect.objectContaining({isolationLevel:"RepeatableRead"}));
  });
  it("denies unknown/foreign/inactive branches before querying any money",async()=>{
    const {tx,db}=fixture();await expect(readBranchOverview(db as any,"session","foreign")).rejects.toMatchObject({status:404});expect(tx.sale.groupBy).not.toHaveBeenCalled();
  });
  it.each(["manager","staff","attendant"])("denies %s and never returns branch names",async role=>{
    const {tx,db}=fixture(role);await expect(readBranchOverview(db as any,"session",null)).rejects.toMatchObject({status:403});expect(tx.shop.findMany).not.toHaveBeenCalled();
  });
  it("requires an active unexpired owner session",async()=>{
    const {tx,db}=fixture();await expect(readBranchOverview(db as any,undefined,null)).rejects.toMatchObject({status:401});
    tx.session.findUnique.mockResolvedValue(null);await expect(readBranchOverview(db as any,"bad",null)).rejects.toMatchObject({status:401});expect(tx.shop.findMany).not.toHaveBeenCalled();
  });
});
