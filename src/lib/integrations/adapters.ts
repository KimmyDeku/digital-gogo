import "server-only";
// Service adapters. Each one talks to a real API and verifies results; nothing here fakes success.
// To add an African provider (e.g. EcoCash, M-Pesa, ZESA tokens), add an entry to SERVICES in lib/services.ts
// and implement its operations here behind the same approval-first flow.
import { accessToken } from "./oauth";

const G = "https://gmail.googleapis.com/gmail/v1/users/me";
const GRAPH = "https://graph.microsoft.com/v1.0/me";

async function call(url: string, token: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) { const t = await r.text().catch(() => ""); throw new Error(`${new URL(url).host} returned ${r.status}${t ? ": " + t.slice(0, 200) : ""}`); }
  return r.status === 202 || r.status === 204 ? null : r.json();
}

function encodeHeader(v: string) { return /[^\x20-\x7e]/.test(v) ? `=?UTF-8?B?${Buffer.from(v).toString("base64")}?=` : v; }
const validEmail = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s.trim());

export interface SendResult { status: "confirmed" | "submitted"; externalId: string | null; detail: string }

export async function sendEmail(userId: string, via: "gmail" | "outlook", m: { to: string; subject: string; body: string }): Promise<SendResult> {
  const to = m.to.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  if (!to.length || !to.every(validEmail)) throw new Error("The recipient isn't a valid email address. Edit the draft and add one.");
  if (via === "gmail") {
    const token = await accessToken(userId, "google");
    const raw = [`To: ${to.join(", ")}`, `Subject: ${encodeHeader(m.subject || "(no subject)")}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", Buffer.from(m.body).toString("base64")].join("\r\n");
    const sent = await call(`${G}/messages/send`, token, { method: "POST", body: JSON.stringify({ raw: Buffer.from(raw).toString("base64url") }) }) as { id: string };
    // Verification: read the message back and check Gmail filed it as SENT.
    const check = await call(`${G}/messages/${sent.id}?format=minimal`, token) as { labelIds?: string[] };
    return check.labelIds?.includes("SENT")
      ? { status: "confirmed", externalId: sent.id, detail: "Gmail confirmed it is in your Sent folder." }
      : { status: "submitted", externalId: sent.id, detail: "Gmail accepted it but hasn't filed it as sent yet." };
  }
  const token = await accessToken(userId, "microsoft");
  await call(`${GRAPH}/sendMail`, token, { method: "POST", body: JSON.stringify({ message: { subject: m.subject, body: { contentType: "Text", content: m.body }, toRecipients: to.map((a) => ({ emailAddress: { address: a } })) }, saveToSentItems: true }) });
  // Outlook returns no id; verify by finding it in Sent Items.
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const j = await call(`${GRAPH}/mailFolders/SentItems/messages?$top=5&$orderby=sentDateTime desc&$select=id,subject,sentDateTime`, token) as { value: { id: string; subject: string; sentDateTime: string }[] };
    const hit = j.value.find((x) => x.subject === m.subject && Date.now() - Date.parse(x.sentDateTime) < 5 * 60_000);
    if (hit) return { status: "confirmed", externalId: hit.id, detail: "Outlook confirmed it is in your Sent Items." };
  }
  return { status: "submitted", externalId: null, detail: "Outlook accepted it, but it hasn't appeared in Sent Items yet." };
}

export async function searchEmail(userId: string, via: "gmail" | "outlook", query: string, max = 8) {
  if (via === "gmail") {
    const token = await accessToken(userId, "google");
    const list = await call(`${G}/messages?maxResults=${max}&q=${encodeURIComponent(query || "in:inbox")}`, token) as { messages?: { id: string }[] };
    const out = [];
    for (const { id } of list.messages || []) {
      const m = await call(`${G}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, token) as { snippet: string; labelIds?: string[]; payload: { headers: { name: string; value: string }[] } };
      const h = (n: string) => m.payload.headers.find((x) => x.name === n)?.value || "";
      out.push({ id, from: h("From"), subject: h("Subject"), date: h("Date"), snippet: m.snippet, unread: !!m.labelIds?.includes("UNREAD") });
    }
    return out;
  }
  const token = await accessToken(userId, "microsoft");
  const q = query ? `&$search="${query.replace(/"/g, "")}"` : "";
  const j = await call(`${GRAPH}/messages?$top=${max}&$select=id,subject,from,receivedDateTime,bodyPreview,isRead${q}`, token) as { value: { id: string; subject: string; from?: { emailAddress: { address: string; name: string } }; receivedDateTime: string; bodyPreview: string; isRead: boolean }[] };
  return j.value.map((x) => ({ id: x.id, from: x.from ? `${x.from.emailAddress.name} <${x.from.emailAddress.address}>` : "", subject: x.subject, date: x.receivedDateTime, snippet: x.bodyPreview.slice(0, 300), unread: !x.isRead }));
}

export async function listEvents(userId: string, via: "google_calendar" | "outlook", fromIso: string, toIso: string) {
  if (via === "google_calendar") {
    const token = await accessToken(userId, "google");
    const j = await call(`https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=50&timeMin=${encodeURIComponent(fromIso)}&timeMax=${encodeURIComponent(toIso)}`, token) as { items: { summary?: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string }; location?: string }[] };
    return j.items.map((e) => ({ title: e.summary || "(no title)", start: e.start.dateTime || e.start.date, end: e.end.dateTime || e.end.date, location: e.location || "" }));
  }
  const token = await accessToken(userId, "microsoft");
  const j = await call(`${GRAPH}/calendarView?startDateTime=${encodeURIComponent(fromIso)}&endDateTime=${encodeURIComponent(toIso)}&$top=50&$orderby=start/dateTime&$select=subject,start,end,location`, token, { headers: { Prefer: 'outlook.timezone="UTC"' } }) as { value: { subject: string; start: { dateTime: string }; end: { dateTime: string }; location?: { displayName: string } }[] };
  return j.value.map((e) => ({ title: e.subject, start: e.start.dateTime + "Z", end: e.end.dateTime + "Z", location: e.location?.displayName || "" }));
}
