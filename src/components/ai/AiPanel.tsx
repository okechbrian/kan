"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { ownerContext } from "../../lib/dashboard/access";
import { SAFE_FALLBACK } from "../../lib/ai/guard";

const prompts = [
  "How much did we sell today?", "Compare sales over the last seven days.",
  "What were our expenses this week?", "How many products are low on stock?",
  "What is our deni balance?", "How many expiry alerts do we have?"
];

type Result = { answer: string; branch?: string; asOf?: string };

export function AiPanel() {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [pin, setPin] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [asking, setAsking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const clear = () => {
      request.current?.abort();
      setQuestion(""); setPin(""); setResult(null); setConfirm(false); setAsking(false);
    };
    const hide = () => { if (document.hidden) clear(); };
    window.addEventListener("kan-session", clear);
    window.addEventListener("storage", clear);
    document.addEventListener("visibilitychange", hide);
    return () => {
      request.current?.abort();
      window.removeEventListener("kan-session", clear);
      window.removeEventListener("storage", clear);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  async function ask() {
    if (!question.trim() || asking || pin.length < 4) return;
    const scope = new AbortController();
    request.current = scope;
    setAsking(true); setResult(null); setPin(""); setConfirm(false);
    try {
      const owner = await ownerContext();
      const response = await fetch("/api/ai/assist", {
        method: "POST", cache: "no-store", signal: scope.signal,
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({question:question.trim(),shop:owner.shopId,actor:{id:owner.userId,pin}})
      });
      const data = await response.json();
      const current = await ownerContext(owner.shopId);
      if (scope.signal.aborted || owner.userId !== current.userId) return;
      if (response.ok && data.shop === owner.shopId && data.asOf) setResult(data);
      else setResult({answer: data.answer ?? (response.status === 429 ? "Request limit reached. Try again later or use Reports."
        : data.error === "enterprise_required" ? "This assistant requires an active Enterprise plan."
        : response.status === 401 || response.status === 403 ? "Check your cloud owner sign-in and owner PIN."
        : response.status === 404 ? "Pair this till to an active branch in your business."
        : SAFE_FALLBACK)});
    } catch {
      if (!scope.signal.aborted) setResult({answer:"Unable to reach the assistant. Check your connection or use Reports."});
    } finally {
      if (!scope.signal.aborted) setAsking(false);
    }
  }

  function edit(text: string) {
    setQuestion(text); setResult(null); setConfirm(false);
  }

  return <div className="mx-auto max-w-3xl space-y-5 text-navy">
    <header>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><Sparkles className="h-6 w-6 text-teal" />AI assistant</h1>
      <p className="mt-2 text-sm">Enterprise owners · Synced records for the paired branch · Uganda time</p>
    </header>
    <div className="card space-y-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {prompts.map(text => <button key={text} type="button" disabled={asking} onClick={() => edit(text)}
          className="min-h-12 rounded-xl border border-navy/15 px-3 py-2 text-left text-sm font-semibold hover:bg-teal/10">{text}</button>)}
      </div>
      <label className="block text-sm font-semibold">Ask about your branch
        <textarea className="input mt-1 w-full" rows={3} disabled={asking} maxLength={320}
          placeholder="How much did we sell today?" value={question} onChange={e => edit(e.target.value)} />
      </label>
      <p className="text-sm">Groq identifies the report from selected keywords. Kan calculates the figures. Leave names and contact details out of your question. Unsynced sales are excluded.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => {e.preventDefault(); void ask();}}>
        <label className="block text-sm font-semibold">Owner PIN
          <input type="password" inputMode="numeric" autoComplete="off" disabled={asking}
            className="input mt-1 block w-40" maxLength={6} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g,""))}/>
        </label>
        <button className="btn-primary min-h-11 disabled:opacity-50" disabled={asking || !question.trim() || pin.length < 4}>
          {asking ? "Checking…" : "Ask"}
        </button>
      </form>
    </div>
    {result && <section role="status" className="card space-y-3">
      {result.asOf && <p className="text-sm font-semibold">{result.branch} · {new Date(result.asOf).toLocaleString("en-GB",{timeZone:"Africa/Kampala"})} EAT</p>}
      <p className="text-lg">{result.answer}</p>
      {result.asOf && (confirm ? <div className="flex flex-wrap gap-2">
        <button className="btn-primary min-h-11" onClick={() => router.push("/app/reports")}>Confirm opening Reports</button>
        <button className="btn-secondary min-h-11" onClick={() => setConfirm(false)}>Cancel</button>
      </div> : <button className="btn-secondary min-h-11" onClick={() => setConfirm(true)}>View reports</button>)}
    </section>}
    <p className="text-sm">Read only. The assistant cannot post sales, send money or change your books.</p>
  </div>;
}
