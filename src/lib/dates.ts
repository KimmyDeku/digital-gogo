// Time-zone aware date helpers shared by server and client.
import type { Automation, Recurrence } from "./types";

export const DAY = 86_400_000;
export const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface Fmt { timezone: string; dateFormat: "day-first" | "month-first" }

export function fmtDate(ms: number | string | null | undefined, f: Fmt, o: Intl.DateTimeFormatOptions = {}) {
  if (ms == null || ms === "") return "";
  const d = new Date(ms);
  try { return new Intl.DateTimeFormat(f.dateFormat === "month-first" ? "en-US" : "en-GB", { timeZone: f.timezone, ...o }).format(d); }
  catch { return d.toLocaleString(); }
}
export const fmtDay = (ms: number | string | null | undefined, f: Fmt) => fmtDate(ms, f, { weekday: "short", day: "numeric", month: "short" });
export const fmtTime = (ms: number | string | null | undefined, f: Fmt) => fmtDate(ms, f, { hour: "2-digit", minute: "2-digit" });
export const fmtFull = (ms: number | string | null | undefined, f: Fmt) => fmtDate(ms, f, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Offset (ms) of a time zone from UTC at a given instant. */
export function tzOffset(tz: string, at: number) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(at)).reduce<Record<string, number>>((a, x) => { if (x.type !== "literal") a[x.type] = Number(x.value); return a; }, {});
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}
/** Wall-clock parts of an instant in a time zone. */
export function partsIn(tz: string, at: number) {
  const d = new Date(at + tzOffset(tz, at));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), dow: d.getUTCDay() };
}
/** Instant for wall-clock y/m/d h:min in a time zone. */
export function zoned(tz: string, y: number, m: number, d: number, h = 0, min = 0) {
  const guess = Date.UTC(y, m, d, h, min);
  let t = guess - tzOffset(tz, guess);
  t = guess - tzOffset(tz, t);
  return t;
}
export function startOfDayIn(tz: string, at = Date.now()) { const p = partsIn(tz, at); return zoned(tz, p.y, p.m, p.d); }

/** Parse "YYYY-MM-DDTHH:mm" (or "YYYY-MM-DD") as wall-clock time in tz. Returns ISO or null. */
export function parseLocal(v: string | null | undefined, tz: string): string | null {
  if (!v) return null;
  const m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (!m) { const t = Date.parse(String(v)); return isNaN(t) ? null : new Date(t).toISOString(); }
  return new Date(zoned(tz, +m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 9, m[5] ? +m[5] : 0)).toISOString();
}
/** ISO → value for <input type="datetime-local"> in tz. */
export function toLocalInput(iso: string | null | undefined, tz: string) {
  if (!iso) return "";
  const p = partsIn(tz, Date.parse(iso)); const z = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${z(p.m + 1)}-${z(p.d)}T${z(p.h)}:${z(p.min)}`;
}

export function rel(iso: string | number | null | undefined, f: Fmt) {
  if (!iso) return "";
  const ms = typeof iso === "number" ? iso : Date.parse(iso);
  const diff = ms - Date.now(), a = Math.abs(diff), past = diff < 0;
  const sd = Math.round((startOfDayIn(f.timezone, ms) - startOfDayIn(f.timezone)) / DAY);
  if (a < 60e3) return past ? "just now" : "in a moment";
  if (a < 36e5) { const m = Math.round(a / 6e4); return past ? `${m} min ago` : `in ${m} min`; }
  if (sd === 0) return (past ? "earlier today, " : "today, ") + fmtTime(ms, f);
  if (sd === 1) return "tomorrow, " + fmtTime(ms, f);
  if (sd === -1) return "yesterday";
  if (sd > 1 && sd < 7) return `in ${sd} days`;
  if (sd < -1 && sd > -7) return `${-sd} days ago`;
  return fmtDay(ms, f);
}

/** Next due date for a recurring task, computed in the user's time zone. */
export function nextOccurrence(iso: string, rec: Recurrence, interval: number, unit: "day" | "week" | "month", tz: string): string | null {
  const at = Date.parse(iso); const p = partsIn(tz, at);
  let y = p.y, m = p.m, d = p.d;
  const add = (days: number) => { const t = new Date(Date.UTC(y, m, d + days)); y = t.getUTCFullYear(); m = t.getUTCMonth(); d = t.getUTCDate(); };
  if (rec === "daily") add(1);
  else if (rec === "weekdays") { do add(1); while ([0, 6].includes(new Date(Date.UTC(y, m, d)).getUTCDay())); }
  else if (rec === "weekly") add(7);
  else if (rec === "monthly") { m += 1; }
  else if (rec === "custom") { if (unit === "month") m += interval; else add(unit === "week" ? 7 * interval : interval); }
  else return null;
  return new Date(zoned(tz, y, m, d, p.h, p.min)).toISOString();
}
export function recurrenceText(t: { recurrence: Recurrence; recurrence_interval: number; recurrence_unit: string }) {
  if (t.recurrence === "custom") return `every ${t.recurrence_interval} ${t.recurrence_unit}${t.recurrence_interval === 1 ? "" : "s"}`;
  return t.recurrence === "weekdays" ? "every weekday" : t.recurrence;
}

/** Next run of an automation after `from`, in tz. */
export function nextRun(a: Pick<Automation, "frequency" | "day_of_week" | "day_of_month" | "time_of_day">, tz: string, from = Date.now()): string {
  const [h, mi] = (a.time_of_day || "08:00").split(":").map(Number);
  const p = partsIn(tz, from);
  let y = p.y, m = p.m, d = p.d;
  const at = () => zoned(tz, y, m, d, h, mi);
  if (a.frequency === "daily") { if (at() <= from) d += 1; }
  else if (a.frequency === "weekly") { d += ((a.day_of_week - p.dow + 7) % 7); if (at() <= from) d += 7; }
  else { d = a.day_of_month; if (at() <= from) m += 1; }
  const n = new Date(Date.UTC(y, m, d)); y = n.getUTCFullYear(); m = n.getUTCMonth(); d = n.getUTCDate();
  return new Date(at()).toISOString();
}
export function scheduleText(a: Pick<Automation, "frequency" | "day_of_week" | "day_of_month" | "time_of_day" | "trigger">) {
  if (a.trigger === "manual") return "Runs when you start it";
  if (a.frequency === "daily") return `Every day at ${a.time_of_day}`;
  if (a.frequency === "weekly") return `Every ${DOW[a.day_of_week]} at ${a.time_of_day}`;
  return `Monthly on day ${a.day_of_month} at ${a.time_of_day}`;
}
export const remindText = (m: number | null) => m == null ? "No reminder" : !m ? "At due time" : m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? "" : "s"} before` : m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"} before` : `${m} min before`;
export const trunc = (s: string | null | undefined, n: number) => { const v = String(s ?? ""); return v.length > n ? v.slice(0, n - 1) + "…" : v; };
