"use client";
import { useEffect, useRef, useState } from "react";
import { useGogo, type OutAttachment } from "@/components/app/store";
import { Icon } from "@/components/ui/icons";

interface Pending extends OutAttachment { id: string; preview?: string }
const toB64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(f); });

/* Minimal typing for the Web Speech API (not in TS's DOM lib everywhere). */
interface SpeechRec { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }

export function Composer({ placeholder, big, onSend, autoFocus, initial = "" }: { placeholder: string; big?: boolean; autoFocus?: boolean; initial?: string; onSend: (text: string, atts: OutAttachment[]) => void }) {
  const g = useGogo();
  const [text, setText] = useState(initial); const [atts, setAtts] = useState<Pending[]>([]);
  const [listening, setListening] = useState(false); const [partial, setPartial] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null); const file = useRef<HTMLInputElement>(null); const rec = useRef<SpeechRec | null>(null);
  const [speech, setSpeech] = useState(false);
  useEffect(() => { setSpeech(typeof window !== "undefined" && !!((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition)); }, []);
  useEffect(() => { if (initial) { setText(initial); ta.current?.focus(); } }, [initial]);
  useEffect(() => { const t = ta.current; if (!t) return; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 240) + "px"; }, [text]);

  const running = !!g.run;
  const submit = () => {
    if (running) { g.toast("Gogo is still working on your last request."); return; }
    if (!text.trim() && !atts.length) return;
    onSend(text.trim(), atts.map(({ id: _id, preview: _p, ...a }) => a)); setText(""); setAtts([]);
  };
  const pick = async (files: FileList | null) => {
    for (const f of Array.from(files || []).slice(0, 5 - atts.length)) {
      if (f.size > 20 * 1024 * 1024) { g.toast(`${f.name} is over 20 MB.`); continue; }
      const id = crypto.randomUUID();
      if (/^image\/(jpeg|png|gif|webp)$/.test(f.type)) {
        if (f.size > 5 * 1024 * 1024) { g.toast(`${f.name} is over 5 MB. Images must be smaller.`); continue; }
        setAtts((a) => [...a, { id, name: f.name, kind: "image", mediaType: f.type, preview: URL.createObjectURL(f) }]);
        const data = await toB64(f); setAtts((a) => a.map((x) => (x.id === id ? { ...x, data } : x)));
      } else if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        const data = await toB64(f); setAtts((a) => [...a, { id, name: f.name, kind: "pdf", data }]);
      } else if (f.type.startsWith("text/") || /\.(md|txt|csv|json|tsv)$/i.test(f.name)) {
        const t = (await f.text()).slice(0, 200_000); setAtts((a) => [...a, { id, name: f.name, kind: "text", text: t }]);
      } else setAtts((a) => [...a, { id, name: f.name, kind: "file" }]);
    }
  };
  const mic = () => {
    if (listening) { rec.current?.stop(); return; }
    const W = window as unknown as Record<string, new () => SpeechRec>;
    const R = W.SpeechRecognition || W.webkitSpeechRecognition; if (!R) return;
    const r = new R(); rec.current = r; r.lang = navigator.language || "en-GB"; r.interimResults = true; r.continuous = false;
    r.onresult = (e) => {
      let fin = "", mid = "";
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) fin += x[0].transcript; else mid += x[0].transcript; }
      setPartial(mid); if (fin) setText((t) => (t ? t + " " : "") + fin.trim());
    };
    r.onend = () => { setListening(false); setPartial(""); };
    r.onerror = (e) => { setListening(false); if (e.error === "not-allowed") g.toast("Microphone access was declined. You can keep typing."); };
    setListening(true); r.start();
  };
  return (
    <div className={`composer ${big ? "big" : ""}`}>
      {atts.length > 0 && <div className="attachments">{atts.map((a) => (
        <span className="att" key={a.id}>{a.preview ? <img src={a.preview} alt="" /> : <Icon name="file" size={16} />}<span>{a.name}</span>
          <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setAtts((x) => x.filter((y) => y.id !== a.id))} aria-label={`Remove ${a.name}`}><Icon name="x" /></button></span>))}</div>}
      {listening && <div className="partial">{partial || "Listening…"}</div>}
      <div className="inrow">
        <label className="sr" htmlFor={`ta-${placeholder.length}`}>Message Gogo</label>
        <textarea id={`ta-${placeholder.length}`} ref={ta} rows={1} placeholder={placeholder} value={text} autoFocus={autoFocus}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        <input ref={file} type="file" multiple hidden accept="image/*,.txt,.md,.csv,.json,.tsv,.pdf,text/*" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        <button type="button" className="plus" onClick={() => file.current?.click()} aria-label="Add a photo or file" title="Add a photo or file"><Icon name="plus" /></button>
        {speech && <button type="button" className={`mic ${listening ? "on" : ""}`} onClick={mic} aria-label={listening ? "Stop dictation" : "Speak your message"} title={listening ? "Stop" : "Speak"}><Icon name="mic" /></button>}
        {running ? <button type="button" className="btn sm stop" onClick={g.stop}><Icon name="stop" /> Stop</button>
          : (text.trim() || atts.length) ? <button type="button" className="send" onClick={submit} aria-label="Send"><Icon name="send" /></button> : null}
      </div>
    </div>
  );
}
