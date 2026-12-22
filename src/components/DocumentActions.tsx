"use client";
import { ThermalPrint } from "./ThermalPrint";
import {useEffect,useRef,useState} from "react";
import {documentHtml,documentText,type CustomerDocument} from "../lib/commerce/customer-document";

export function DocumentActions({document:doc}:{document:CustomerDocument}) {
  const [status,setStatus]=useState("");
  const [showText,setShowText]=useState(false);
  const frame=useRef<HTMLIFrameElement|null>(null);
  useEffect(()=>()=>frame.current?.remove(),[]);

  function print() {
    try {
      const html=documentHtml(doc);
      frame.current?.remove();
      const child=document.createElement("iframe");
      child.title="Printable customer document";
      child.style.cssText="position:fixed;bottom:0;right:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
      child.onload=()=>{
        if (frame.current!==child) return;
        try {
          if (!child.contentWindow) throw new Error();
          child.contentWindow.focus();
          child.contentWindow.print();
        } catch {setStatus("Print could not open. Download the document and print it from your browser.");}
      };
      child.srcdoc=html;
      frame.current=child;
      document.body.appendChild(child);
    } catch(error) {setStatus(error instanceof Error?error.message:"Unable to prepare print");}
  }

  function download() {
    try {
      const url=URL.createObjectURL(new Blob([documentHtml(doc)],{type:"text/html;charset=utf-8"}));
      const link=document.createElement("a");
      link.href=url;
      link.download=doc.kind+"-"+doc.id.replace(/[^a-zA-Z0-9_-]/g,"-").slice(0,80)+".html";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus("Document saved for sending or printing.");
    } catch(error) {setStatus(error instanceof Error?error.message:"Unable to prepare download");}
  }

  async function share() {
    let text:string;
    try {text=documentText(doc);} catch(error) {setStatus(error instanceof Error?error.message:"Unable to prepare document");return;}
    try {
      if(navigator.share) {
        await navigator.share({title:doc.kind==="receipt"?"Sales receipt":"Unpaid order invoice",text});
        setStatus("Document passed to the selected app.");
      } else if(navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setStatus("Document copied. Paste it into the app you want to send it from.");
      } else {
        setShowText(true);
      }
    } catch(error) {
      if(error instanceof DOMException && error.name==="AbortError") {setStatus("Sharing cancelled.");return;}
      setShowText(true);
      setStatus("Select and copy the document text to share it.");
    }
  }

  return <div className="space-y-2 print:hidden">
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-secondary min-h-11" onClick={print}>Print {doc.kind}</button>
      <button type="button" className="btn-secondary min-h-11" onClick={download}>Download {doc.kind}</button>
      <button type="button" className="btn-secondary min-h-11" onClick={()=>void share()}>Share {doc.kind}</button>
    </div>
    {doc.kind === "receipt" && <ThermalPrint receipt={doc} />}
    {status && <p role="status" className="text-sm">{status}</p>}
    {showText && <textarea aria-label="Document text to copy" readOnly rows={9} className="input w-full" value={documentText(doc)}/>}
  </div>;
}
