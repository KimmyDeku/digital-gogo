import "server-only";
// Live exchange rates from open.er-api.com (free, no key). Every result carries the source's own timestamp.
let cache: { at: number; base: string; data: { rates: Record<string, number>; updated: string } } | null = null;

export async function getRates(base = "USD") {
  if (cache && cache.base === base && Date.now() - cache.at < 30 * 60_000) return cache.data;
  const r = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!r.ok) throw new Error(`Exchange-rate service returned ${r.status}`);
  const j = await r.json() as { result: string; rates: Record<string, number>; time_last_update_utc: string };
  if (j.result !== "success") throw new Error("Exchange-rate service had no data for " + base);
  const data = { rates: j.rates, updated: j.time_last_update_utc };
  cache = { at: Date.now(), base, data };
  return data;
}
/** ZiG is published as ZWG by most sources. */
const code = (c: string) => (c.toUpperCase() === "ZIG" ? "ZWG" : c.toUpperCase());

export async function convert(amount: number, from: string, to: string) {
  const data = await getRates("USD");
  const f = data.rates[code(from)], t = data.rates[code(to)];
  if (!f || !t) throw new Error(`No current rate for ${!f ? from : to} from the exchange-rate service`);
  const rate = t / f;
  return { amount, from, to, rate, result: Math.round(amount * rate * 100) / 100, rate_updated: data.updated, source: "open.er-api.com (ExchangeRate-API)" };
}
