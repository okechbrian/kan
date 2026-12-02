import {expect,it} from "vitest";
import {documentHtml,documentText,validDocumentLogo,type CustomerDocument} from "../src/lib/commerce/customer-document";
const doc:CustomerDocument={kind:"receipt",id:"held:full-id",date:"2026-12-01T22:00:00Z",shop:"Shop",customer:"Buyer <script>",lines:[{name:"Sugar",qty:2,unitPrice:3000}],total:6000,tenders:[{method:"cash",amount:4000},{method:"credit",amount:2000}]};
it("keeps split tenders, full reference, local date and original UGX",()=>{
 expect(documentText(doc)).toContain("Cash: UGX 4,000");
 expect(documentText(doc)).toContain("Credit (deni): UGX 2,000");
 expect(documentText(doc)).toContain("2 Dec 2026");
 expect(documentText(doc)).toContain("held:full-id");
 expect(()=>documentText({...doc,total:6001})).toThrow();
 expect(()=>documentText({...doc,tenders:[]})).toThrow();
});
it("escapes customer and footer text, and refuses active logo formats",()=>{
 expect(documentHtml({...doc,note:"</pre><script>"})).not.toContain("<script>");
 expect(validDocumentLogo("data:image/svg+xml;base64,AAAA")).toBe(false);
 expect(documentHtml({...doc,logo:"https://example.com/pixel"})).not.toContain("example.com");
});
it("labels an invoice as a quote even without tenders and retains cancellation",()=>{
 const text=documentText({...doc,kind:"invoice",tenders:undefined,status:"cancelled"});
 expect(text).toContain("CANCELLED");
 expect(text).toContain("No goods issued, payment received or debt posted");
});
