"use client";
import type { ReactNode } from "react";
import { Icon } from "./icons";

export const STATUS: Record<string, [string, string]> = {
  completed: ["Completed", "ok"], confirmed: ["Confirmed", "ok"], approved: ["Approved", "ok"], submitted: ["Submitted", "ok"], done: ["Completed", "ok"],
  awaiting_approval: ["Awaiting approval", "wait"], waiting: ["Waiting for you", "wait"], suggested: ["Suggested", "wait"], drafted: ["Drafted", "wait"], scheduled: ["Scheduled", "wait"],
  in_progress: ["In progress", "live"], running: ["In progress", "live"], blocked: ["Blocked", "bad"], failed: ["Failed", "bad"], rejected: ["Rejected", ""], stopped: ["Stopped", ""], pending: ["Pending", ""],
};
export function Pill({ s, children }: { s: string; children?: ReactNode }) {
  const [l, c] = STATUS[s] || [s, ""];
  return <span className={`pill ${c}`}>{children ?? l}</span>;
}
export function Check({ done, onClick, label }: { done: boolean; onClick: () => void; label?: string }) {
  return <button type="button" className={`check ${done ? "done" : ""}`} onClick={onClick} aria-label={label || (done ? "Mark as not done" : "Mark as done")}>{done && <Icon name="check" />}</button>;
}
export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="empty"><div className="frieze" /><h3>{title}</h3><p>{body}</p>{action}</div>;
}
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" className={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />;
}
export function Dots() { return <span className="dots"><i /><i /><i /></span>; }
