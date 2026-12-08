"use client";
import { useState } from "react";
import { useGogo } from "@/components/app/store";
import { STATUS } from "@/components/ui/bits";
import { DAY } from "@/lib/dates";
import { ActivityRow } from "./shared";

const STS = ["completed", "confirmed", "submitted", "awaiting_approval", "approved", "rejected", "drafted", "suggested", "scheduled", "in_progress", "blocked", "failed"];

export function ActivityView() {
  const g = useGogo(); const [status, setStatus] = useState("all"); const [cat, setCat] = useState("all"); const [range, setRange] = useState("30");
  const cutoff = range === "all" ? 0 : Date.now() - Number(range) * DAY;
  const cats = [...new Set(g.activity_logs.map((a) => a.category))].sort();
  const items = g.activity_logs.filter((a) => Date.parse(a.created_at) >= cutoff && (status === "all" || a.status === status) && (cat === "all" || a.category === cat)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return (
    <div className="view">
      <div className="page-h"><div><h1>Activity</h1><p>A record of everything Gogo has done for you, including what it couldn’t do.</p></div></div>
      <div className="filters">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status"><option value="all">All statuses</option>{STS.map((s) => <option key={s} value={s}>{STATUS[s]?.[0] || s}</option>)}</select>
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter by category"><option value="all">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="input" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Filter by date"><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option></select>
      </div>
      <div className="card">{items.length ? <div className="rows">{items.map((a) => <ActivityRow key={a.id} a={a} />)}</div> : <div className="empty-mini">{g.loaded ? "Nothing matches these filters." : "Loading…"}</div>}</div>
      <p className="small faint">Status words mean exactly what they say. “Approved” means you said yes; it doesn’t mean anything was sent. “Submitted” means a service accepted it; “Confirmed” means Gogo checked it went through. “Blocked” means Gogo couldn’t carry it out, usually because no service is connected.</p>
    </div>
  );
}
