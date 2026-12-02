import { expect, it } from "vitest";
import { parseReturn, reconcileReturn } from "../src/lib/commerce/sale-returns";

const line = {id:"line",qty:3,unit_price:5000,product_id:"milk",batch_id:"lot",buying_price_snapshot:2100};
const tenders = [{method:"cash",amount:6000},{method:"credit",amount:9000}];
const input = {id:"first",saleId:"sale",shopId:"shop",shiftId:"next-shift",received:true,creditReviewed:true,reason:"Returned intact",lines:[{lineId:"line",qty:1}]};
const first = parseReturn({...input,refunds:{cash:2000,credit:3000}});
it("reconciles partial returns at the original paid price and cost",()=>{
  expect(reconcileReturn(first,[line],tenders,[],4000)).toEqual({total:5000,slices:[{line,qty:1}]});
});
it("caps cumulative lines and credit, including collected credit paid from cash",()=>{
  expect(()=>reconcileReturn({...first,lines:[{lineId:"line",qty:3}]},[line],tenders,[first],9000)).toThrow("remaining original line");
  const next=parseReturn({...input,id:"next",refunds:{credit:3000,collected_credit_cash:2000}});
  expect(()=>reconcileReturn(next,[line],tenders,[first],1000)).toThrow("current customer balance");
  expect(()=>reconcileReturn(next,[line],tenders,[first,first],9000)).toThrow("remaining original credit");
});
it("requires physical receipt and external MoMo evidence",()=>{
  expect(()=>parseReturn({...input,received:false})).toThrow("physical");
  expect(()=>parseReturn({...input,refunds:{mtn_momo:5000}})).toThrow("external MoMo");
});
