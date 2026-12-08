// Tiny markdown renderer: escapes everything first, then applies a few safe formats.
// Only https links are allowed. Output is safe for dangerouslySetInnerHTML.
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function inline(s: string) {
  return s.replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
export function md(src: string) {
  const out: string[] = []; let list: { t: "ul" | "ol"; items: string[] } | null = null; let para: string[] = []; let code: string[] | null = null;
  const flushP = () => { if (para.length) { out.push("<p>" + inline(para.join("<br>")) + "</p>"); para = []; } };
  const flushL = () => { if (list) { out.push(`<${list.t}>` + list.items.map((i) => "<li>" + inline(i) + "</li>").join("") + `</${list.t}>`); list = null; } };
  for (const ln of esc(src).split("\n")) {
    if (code) { if (/^```/.test(ln)) { out.push("<pre><code>" + code.join("\n") + "</code></pre>"); code = null; } else code.push(ln); continue; }
    if (/^```/.test(ln)) { flushP(); flushL(); code = []; continue; }
    let m;
    if ((m = ln.match(/^#{1,4}\s+(.*)/))) { flushP(); flushL(); out.push("<h4>" + inline(m[1]) + "</h4>"); continue; }
    if ((m = ln.match(/^\s*[-*•]\s+(.*)/))) { flushP(); if (!list || list.t !== "ul") { flushL(); list = { t: "ul", items: [] }; } list.items.push(m[1]); continue; }
    if ((m = ln.match(/^\s*\d+[.)]\s+(.*)/))) { flushP(); if (!list || list.t !== "ol") { flushL(); list = { t: "ol", items: [] }; } list.items.push(m[1]); continue; }
    if (!ln.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(ln);
  }
  if (code) out.push("<pre><code>" + code.join("\n") + "</code></pre>");
  flushP(); flushL(); return out.join("");
}
export type Piece = { t: "md"; v: string } | { t: "card"; v: unknown } | { t: "pending" };
/** Splits assistant text into prose and ```gogo {json}``` structured cards. */
export function splitCards(text: string, streaming: boolean): Piece[] {
  const parts: Piece[] = []; const re = /```gogo\s*\n?([\s\S]*?)```/g; let last = 0; let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ t: "md", v: text.slice(last, m.index) });
    try { parts.push({ t: "card", v: JSON.parse(m[1]) }); } catch { /* drop malformed card */ }
    last = re.lastIndex;
  }
  const rest = text.slice(last); const open = rest.indexOf("```gogo");
  if (open >= 0) { parts.push({ t: "md", v: rest.slice(0, open) }); if (streaming) parts.push({ t: "pending" }); }
  else parts.push({ t: "md", v: rest });
  return parts.filter((p) => p.t !== "md" || p.v.trim());
}
