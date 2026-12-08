import "server-only";
import { env } from "@/lib/env";

export const searchAvailable = () => !!env.tavilyKey();

/** Live web search through Tavily. Returns real URLs and snippets; nothing is invented. */
export async function webSearch(query: string, max = 5) {
  const r = await fetch("https://api.tavily.com/search", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.tavilyKey()}` },
    body: JSON.stringify({ query, max_results: Math.min(8, Math.max(1, max)), search_depth: "basic", include_answer: false }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Search service returned ${r.status}`);
  const j = await r.json() as { results?: { title: string; url: string; content: string; published_date?: string }[] };
  return (j.results || []).map((x) => ({ title: x.title, url: x.url, snippet: (x.content || "").slice(0, 600), published: x.published_date || null }));
}
