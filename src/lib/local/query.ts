// A small, chainable query builder with the same surface as the parts of supabase-js the app uses.
// It only describes a query; an executor runs it (in-process on the server, or over HTTP from the browser).
export type FilterOp = "eq" | "neq" | "in" | "is" | "not_is" | "lt" | "lte" | "gt" | "gte";
export interface Filter { col: string; op: FilterOp; val: unknown }
export interface QuerySpec {
  table: string; op: "select" | "insert" | "update" | "upsert" | "delete";
  values?: unknown; filters: Filter[]; order: { col: string; asc: boolean; nullsFirst?: boolean }[];
  limit?: number; single?: "single" | "maybe"; count?: boolean; head?: boolean; onConflict?: string;
}
export interface QueryResult { data: unknown; error: { message: string; code?: string } | null; count?: number | null }
export type Executor = (spec: QuerySpec) => Promise<QueryResult>;

export class Query implements PromiseLike<QueryResult> {
  spec: QuerySpec;
  constructor(table: string, private exec: Executor) { this.spec = { table, op: "select", filters: [], order: [] }; }
  select(_cols?: string, opts?: { count?: string; head?: boolean }) { if (opts?.count) this.spec.count = true; if (opts?.head) this.spec.head = true; return this; }
  insert(values: unknown) { this.spec.op = "insert"; this.spec.values = values; return this; }
  update(values: unknown) { this.spec.op = "update"; this.spec.values = values; return this; }
  upsert(values: unknown, opts?: { onConflict?: string }) { this.spec.op = "upsert"; this.spec.values = values; this.spec.onConflict = opts?.onConflict; return this; }
  delete() { this.spec.op = "delete"; return this; }
  private f(col: string, op: FilterOp, val: unknown) { this.spec.filters.push({ col, op, val }); return this; }
  eq(c: string, v: unknown) { return this.f(c, "eq", v); }
  neq(c: string, v: unknown) { return this.f(c, "neq", v); }
  in(c: string, v: unknown[]) { return this.f(c, "in", v); }
  is(c: string, v: unknown) { return this.f(c, "is", v); }
  not(c: string, op: string, v: unknown) { if (op !== "is") throw new Error("not() supports only 'is'"); return this.f(c, "not_is", v); }
  lt(c: string, v: unknown) { return this.f(c, "lt", v); }
  lte(c: string, v: unknown) { return this.f(c, "lte", v); }
  gt(c: string, v: unknown) { return this.f(c, "gt", v); }
  gte(c: string, v: unknown) { return this.f(c, "gte", v); }
  order(col: string, o?: { ascending?: boolean; nullsFirst?: boolean }) { this.spec.order.push({ col, asc: o?.ascending !== false, nullsFirst: o?.nullsFirst }); return this; }
  limit(n: number) { this.spec.limit = n; return this; }
  single() { this.spec.single = "single"; return this; }
  maybeSingle() { this.spec.single = "maybe"; return this; }
  then<A = QueryResult, B = never>(ok?: ((v: QueryResult) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.exec(this.spec).then(ok, bad);
  }
}
