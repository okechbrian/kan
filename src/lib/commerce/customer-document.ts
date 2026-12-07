import {ugx} from "../money";

export type CustomerDocument = {
  kind:"receipt"|"invoice";
  id:string;
  shop:string;
  date:string;
  lines:{name:string;qty:number;unitPrice:number}[];
  tenders?:{method:string;amount:number}[];
  total:number;
  deliveryFee?:number;
  customer?:string;
  note?:string;
  logo?:string;
  status?:string;
};

export function validDocumentLogo(logo:unknown): logo is string {
  return typeof logo==="string" && logo.length<=100000 && (logo==="" || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(logo));
}

export function documentNote(note:unknown): note is string {
  return typeof note==="string" && note.length<=240 && !/[\x00-\x08\x0b-\x1f]/.test(note);
}

const labels:Record<string,string>={cash:"Cash",credit:"Credit (deni)",mtn_momo:"MTN MoMo",airtel_money:"Airtel Money"};
export function documentText(doc:CustomerDocument) {
  const whole=(n:number)=>Number.isSafeInteger(n)&&n>=0;
  const fee=doc.deliveryFee??0;
  if (!whole(doc.total) || !doc.lines.length || doc.lines.some(l=>!whole(l.unitPrice)||!whole(l.qty)||l.qty===0) ||
      !whole(fee) || (doc.kind==="invoice" && fee!==0) ||
      doc.lines.reduce((sum,l)=>sum+l.qty*l.unitPrice,0)+fee!==doc.total) throw new Error("Original document lines do not balance");
  if (doc.kind==="receipt" && (!doc.tenders || doc.tenders.some(t=>!whole(t.amount)) ||
      doc.tenders.reduce((sum,t)=>sum+t.amount,0)!==doc.total)) throw new Error("Original receipt tenders do not balance");
  const date=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Kampala",dateStyle:"medium",timeStyle:"short"}).format(new Date(doc.date));
  return [
    doc.shop,
    doc.kind==="invoice"?"Unpaid order invoice":"Sales receipt",
    doc.id,
    date,
    doc.status==="voided"?"VOIDED":doc.status==="cancelled"?"CANCELLED":undefined,
    doc.customer?"Customer: "+doc.customer:undefined,
    ...doc.lines.map(l=>l.name+" × "+l.qty+" @ "+ugx(l.unitPrice)+" = "+ugx(l.qty*l.unitPrice)),
    fee?"Delivery fee: "+ugx(fee):undefined,
    (doc.kind==="invoice"?"Quoted total: ":"Total: ")+ugx(doc.total),
    ...(doc.kind==="receipt"?(doc.tenders??[]).map(t=>(labels[t.method]??t.method)+": "+ugx(t.amount)):["Quote only. No goods issued, payment received or debt posted."]),
    doc.note,
  ].filter(Boolean).join("\n");
}

function escapeHtml(value:string) {
  return value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
}
export function documentHtml(doc:CustomerDocument) {
  const title=doc.kind==="receipt"?"Sales receipt":"Unpaid order invoice";
  const logo=doc.logo && validDocumentLogo(doc.logo)?'<img alt="Shop logo" src="'+doc.logo+'">':"";
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title><style>body{margin:16px auto;padding:0 12px;max-width:78mm;color:#111;background:white;font:14px/1.6 system-ui}img{display:block;max-width:100%;max-height:22mm;object-fit:contain;margin:0 auto 12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}@media print{body{margin:0 auto}}</style><main>'+logo+'<pre>'+escapeHtml(documentText(doc))+'</pre></main></html>';
}
