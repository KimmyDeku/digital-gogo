import "server-only";
// Preview assistant: used only when no AI provider key is configured, so the app can be tried out.
// It runs the SAME real tools as the AI (tasks, sessions, connect cards, approvals, live currency rates),
// choosing them with simple keyword rules. Every reply is labelled as a scripted preview by run.ts.
import { partsIn, zoned } from "@/lib/dates";
import type { ModelProvider, Msg, TurnArgs, TurnResult } from "./provider";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase()).trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const z = (n: number) => String(n).padStart(2, "0");

const userTexts = (m: Msg[]) => m.filter((x) => x.role === "user").map((x) => x.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join(" ").replace(/\[Attached[\s\S]*$/, "").trim()).filter(Boolean);

function dates(s: string) {
  const out: string[] = []; const re = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join("|")})[a-z]*|(${MONTHS.join("|")})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?`, "gi");
  let m; while ((m = re.exec(s))) out.push(m[1] ? `${+m[1]} ${title(m[2])}` : `${+m[4]} ${title(m[3])}`);
  return out;
}
function place(s: string, word: "from" | "to" | "in" | "near") {
  const stop = "(?=\\s+(?:to|from|for|on|in|next|this|leaving|departing|returning|round|one|and|me|please|at|with|around|between)\\b|[,.?!]|$)";
  const m = s.match(new RegExp(`\\b${word}\\s+([a-z][a-z .'-]*?)${stop}`, "i"));
  const v = m?.[1]?.trim(); return v && !/^(the|a|an|my|me|book|go|fly|travel)$/i.test(v) ? title(v) : "";
}
/** "next friday at 5pm" → YYYY-MM-DDTHH:mm in the user's time zone. */
function when(s: string, tz: string) {
  const t = s.toLowerCase(); const p = partsIn(tz, Date.now()); let add = 1;
  const wd = DAYS.findIndex((d) => t.includes(d));
  if (/\btoday|tonight\b/.test(t)) add = 0;
  else if (/\btomorrow\b/.test(t)) add = 1;
  else if (wd >= 0) { add = (wd - p.dow + 7) % 7 || 7; if (/\bnext\b/.test(t) && add < 3) add += 7; }
  else { const m = t.match(/\bin (\d+) days?\b/); if (m) add = +m[1]; else if (/\bnext week\b/.test(t)) add = 7; }
  let h = /\btonight|evening\b/.test(t) ? 19 : /\bafternoon\b/.test(t) ? 14 : 9, mi = 0;
  const tm = t.match(/\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/) || t.match(/\b(\d{1,2})(?::(\d{2}))\b/);
  if (tm) { h = +tm[1] % 24; mi = tm[2] ? +tm[2] : 0; if (tm[3] === "pm" && h < 12) h += 12; if (tm[3] === "am" && h === 12) h = 0; }
  const d = new Date(Date.UTC(p.y, p.m, p.d + add));
  const local = partsIn(tz, zoned(tz, d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, mi));
  return `${local.y}-${z(local.m + 1)}-${z(local.d)}T${z(local.h)}:${z(local.min)}`;
}

export class PreviewProvider implements ModelProvider {
  name = "preview"; model = "scripted-preview";
  async turn({ system, messages, tools, signal, onText }: TurnArgs): Promise<TurnResult> {
    const has = (n: string) => tools.some((t) => t.name === n);
    const name = system.match(/USER: "([^"]+)"/)?.[1] || "";
    const tz = system.match(/\(([A-Za-z_]+\/[A-Za-z_]+)\)\.\nUSER/)?.[1] || "Africa/Harare";
    const say = async (text: string): Promise<TurnResult> => {
      await sleep(450);
      for (const ch of text.match(/[\s\S]{1,10}/g) || []) { if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" }); onText(ch); await sleep(14); }
      return { text, toolCalls: [], stop: "end" };
    };
    const call = async (tool: string, input: unknown): Promise<TurnResult> => { await sleep(600); return { text: "", toolCalls: [{ id: `pv_${tool}_${Math.random().toString(36).slice(2, 8)}`, name: tool, input }], stop: "tool" }; };

    // 1. After a tool ran: explain what actually happened.
    const last = messages[messages.length - 1];
    const results = last?.parts.filter((p) => p.type === "tool_result") as { id: string; content: string; isError?: boolean }[];
    if (results?.length) {
      const r = results[0]; const tool = r.id.split("_").slice(1, -1).join("_"); let j: Record<string, unknown> = {};
      try { j = JSON.parse(r.content); } catch { /* text */ }
      if (r.isError) return say(`That didn’t work: ${j.error || "the tool failed"}.`);
      if (tool === "create_task") return say(`Done. I’ve added it to your tasks${j.due ? ` for ${j.due}` : ""}, with a reminder. You’ll find it on Home and in Tasks.`);
      if (tool === "browser_open") return say(`I’ve opened it in my browser (session window above). ${j.title ? `The page is “${j.title}”. ` : ""}Add an AI key so I can read the results and compare them for you.`);
      if (tool === "open_browser_session") return say(`I’ve set that up in session ${j.session_id}. Live prices weren’t checked here, so tap **Open live search** to see real options. Nothing has been booked.`);
      if (tool === "request_connection") return say("To do this I’d need access to that account. Connect it, or I can write a draft for you to send yourself.");
      if (tool === "request_approval") return say("It’s ready for your approval below. Nothing has been sent.");
      if (tool === "create_project") return say("Your project is set up. Open it to add files, milestones and decisions, and to start conversations that stay within it.");
      if (tool === "convert_currency") return say(`${j.amount} ${j.from} is about **${Number(j.result).toLocaleString()} ${j.to}** (rate ${Number(j.rate).toPrecision(5)}, updated ${j.rate_updated}, source: ${j.source}).`);
      return say("Done.");
    }

    // 2. Pick a real tool from the request.
    const texts = userTexts(messages); const latest = texts[texts.length - 1] || ""; const t = latest.toLowerCase();
    const recent = texts.slice(-3).join(" . "); const r = recent.toLowerCase();

    if ((/continue without connecting/i.test(t) || /connected .* carry on/i.test(t)) && has("request_approval")) {
      const orig = [...texts].reverse().find((x) => /\b(email|e-mail|message|whatsapp|reply|text)\b/i.test(x) && !/continue without|carry on/i.test(x)) || "";
      const who = orig.match(/\b(?:to|reply to|email|message)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/)?.[1] || "";
      const about = orig.replace(/^.*?\b(?:saying|about|that|to say|telling (?:him|her|them))\s+/i, "").replace(/[.?!]+$/, "") || "your message";
      const msg = /whatsapp|text|sms|message/i.test(orig) && !/email/i.test(orig);
      const via = /connected (gmail|outlook)/i.exec(t)?.[1]?.toLowerCase() || (msg ? "whatsapp" : "gmail");
      const body = `${who ? `Dear ${who},` : "Hello,"}\n\nI wanted to get back to you about this: ${about}.\n\nPlease let me know if you have any questions.\n\nKind regards,\n${name || ""}`.trim();
      return call("request_approval", { type: msg ? "message" : "email", via, title: who ? `${msg ? "Message" : "Reply"} to ${who}` : "Draft message", recipient: who ? `${who} (add their ${msg ? "number" : "email address"})` : "", subject: msg ? undefined : `Re: ${title(about).slice(0, 60)}`, body });
    }
    if (/\b(email|e-mail|reply|whatsapp|message)\b/.test(t) && has("request_connection")) {
      const svc = /whatsapp|message/.test(t) && !/email/.test(t) ? "whatsapp" : "gmail";
      return call("request_connection", { service: svc, reason: `So I can send it for you once you approve the draft.` });
    }
    const fx = latest.match(/([\d,.]+)\s*([A-Za-z]{3})\s*(?:to|in|into)\s*([A-Za-z]{3})\b/);
    if (fx && has("convert_currency") && /convert|rate|how much|worth|\bin\b|\bto\b/i.test(t))
      return call("convert_currency", { amount: Number(fx[1].replace(/,/g, "")), from: fx[2].toUpperCase(), to: fx[3].toUpperCase() });
    const ds = dates(latest);
    if (/\b(flight|flights|fly)\b/.test(t) || (ds.length && /\b(flight|flights|fly)\b/.test(r))) {
      const from = place(recent, "from"), to = place(recent, "to"), all = dates(recent);
      if (!all.length || !to) return say(`${to ? `${to}${from ? ` from ${from}` : ""}, lovely.` : "Happy to help."} ${to ? "" : "Where are you flying to, and from where? "}When do you want to fly out, and is it a round trip? I’ll plan on one adult in economy unless you tell me otherwise.`);
      const ret = all[1] || ""; const q = `Flights from ${from || "my city"} to ${to} on ${all[0]}${ret ? ` returning ${ret}` : ""} economy 1 adult`;
      if (has("browser_open")) return call("browser_open", { url: `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}` });
      return call("open_browser_session", { kind: "flights", title: `${from || "?"} → ${to} · ${all[0]}${ret ? `–${ret}` : ""} · 1 adult economy`, url: `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`,
        fields: [{ label: "From", value: from || "Your city" }, { label: "To", value: to }, { label: "Depart", value: all[0] }, { label: "Return", value: ret || "One way" }, { label: "Passengers", value: "1 adult" }, { label: "Class", value: "Economy" }] });
    }
    if (/\b(hotel|hotels|stay|accommodation|lodge|guesthouse|airbnb)\b/.test(t)) {
      const where = place(latest, "in") || place(latest, "to") || place(latest, "near");
      if (!where) return say("Where would you like to stay, and on which dates?");
      const d = dates(latest); const q = `Hotels in ${where}${d[0] ? ` from ${d[0]}` : ""}${d[1] ? ` to ${d[1]}` : ""}`;
      if (has("browser_open")) return call("browser_open", { url: `https://www.google.com/travel/hotels?q=${encodeURIComponent(q)}` });
      return call("open_browser_session", { kind: "hotels", title: `Stays in ${where}`, url: `https://www.google.com/travel/hotels?q=${encodeURIComponent(q)}`,
        fields: [{ label: "Destination", value: where }, { label: "Check in", value: d[0] || "Flexible" }, { label: "Check out", value: d[1] || "Flexible" }, { label: "Guests", value: "2 adults" }] });
    }
    if (/\b(remind|reminder|don'?t let me forget|due)\b/.test(t)) {
      const what = latest.replace(/^.*?\bremind me (?:to|about|that)\s+/i, "").replace(/\b(today|tonight|tomorrow|next week|this \w+|next \w+|on \w+day|in \d+ days?|at \d{1,2}(:\d{2})?\s*(am|pm)?|\w+day)\b/gi, "").replace(/\s{2,}/g, " ").replace(/[.?!\s]+$/, "").trim();
      if (!what || /^remind/i.test(what)) return say("Of course. What should I remind you about, and when?");
      const bill = /\b(pay|bill|insurance|rent|fees|subscription|zesa|electricity|water|loan)\b/i.test(what);
      return call("create_task", { title: title(what.charAt(0)) + what.slice(1), due: when(latest, tz), category: bill ? "Bills" : "General", priority: bill ? "high" : "medium", remind_minutes_before: bill ? 1440 : 60 });
    }
    if (/\b(project)\b/.test(t) && /\b(create|start|new|set up|setup|make)\b/.test(t)) {
      const nm = latest.match(/project\s+(?:for|called|named|about|on)\s+(.+)/i)?.[1]?.replace(/[.?!]+$/, "") || latest.replace(/^.*?\bproject\b\s*/i, "") || "New project";
      return call("create_project", { name: title(nm).slice(0, 80) || "New project", purpose: latest });
    }
    if (/\bplan (my|the) (week|day)|what('s| is) on|my tasks\b/.test(t)) {
      let tasks: { title: string; due: string | null }[] = [];
      try { tasks = JSON.parse(system.match(/OPEN TASKS: (\[.*\])/)?.[1] || "[]"); } catch { /* none */ }
      if (!tasks.length) return say("You have no open tasks yet. Tell me what’s coming up, for example “Remind me to pay ZESA on Friday”, and I’ll keep track of it.");
      return say(`Here’s what’s on your list:\n\n\`\`\`gogo\n${JSON.stringify({ type: "checklist", title: "Your open tasks", items: tasks.slice(0, 12).map((x) => x.title + (x.due ? ` (${x.due})` : "")) })}\n\`\`\``);
    }
    return say(`Hello${name ? ` ${name}` : ""}. I’m running in preview mode without an AI model, so I can only handle a few kinds of request for now. Try:\n\n- “Book a flight to Tokyo from Harare”\n- “Find a hotel in Victoria Falls”\n- “Remind me to pay my insurance next Friday”\n- “Send an email to Tendai saying yes to the proposal”\n- “Convert 100 USD to ZAR”\n- “Create a project for our family holiday”`);
  }
}
