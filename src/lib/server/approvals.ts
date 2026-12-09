import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Approval } from "@/lib/types";
import { sendEmail } from "@/lib/integrations/adapters";
import { logActivity } from "./log";
import { decideBrowser, sessionForApproval } from "@/lib/browser/resume";

const cat = (t: string) => ({ email: "Communication", message: "Communication", booking: "Travel", purchase: "Shopping", payment: "Finance", publish: "Business" }[t] || "General");

/** Carries out the user's decision. External actions are reported as confirmed only after verification. */
export async function decide(db: SupabaseClient, userId: string, a: Approval, decision: "approve" | "reject", connected: Set<string>) {
  // A click the browser agent held for approval: carry it out (or drop it) on the live session.
  const parked = await sessionForApproval(db, userId, a.id);
  if (parked) return decideBrowser(db, userId, a, decision, parked);

  const now = new Date().toISOString();
  if (decision === "reject") {
    await db.from("approvals").update({ state: "rejected", decided_at: now }).eq("id", a.id).eq("user_id", userId);
    await logActivity(db, userId, { kind: "approval", title: a.title, status: "rejected", category: cat(a.type), conversation_id: a.conversation_id, approval_id: a.id, outcome: "You rejected it. Nothing was done." });
    return { state: "rejected", message: "Rejected. Nothing was done." };
  }

  const via = a.via === "outlook" ? "outlook" : a.via === "gmail" ? "gmail" : null;
  if (a.type === "email" && via && connected.has(via)) {
    // Claim the approval first so a double click can't send twice.
    const { data: claimed } = await db.from("approvals").update({ state: "approved", decided_at: now, result: "submitted", result_detail: "Sending…" }).eq("id", a.id).eq("user_id", userId).eq("state", "awaiting").select("id");
    if (!claimed?.length) return { state: "approved", message: "This was already decided." };
    try {
      const r = await sendEmail(userId, via, { to: a.recipient, subject: a.subject, body: a.body });
      await db.from("approvals").update({ result: r.status, result_detail: r.detail, external_id: r.externalId }).eq("id", a.id).eq("user_id", userId);
      await logActivity(db, userId, { kind: "approval", title: a.title, status: r.status, category: cat(a.type), conversation_id: a.conversation_id, approval_id: a.id, outcome: r.detail });
      return { state: "approved", result: r.status, message: r.status === "confirmed" ? "Sent and confirmed." : "Sent. Waiting for confirmation." };
    } catch (e) {
      const msg = (e as Error).message;
      // Not sent: put it back so the user can fix and retry.
      await db.from("approvals").update({ state: "awaiting", decided_at: null, result: "failed", result_detail: msg }).eq("id", a.id).eq("user_id", userId);
      await logActivity(db, userId, { kind: "approval", title: a.title, status: "failed", category: cat(a.type), conversation_id: a.conversation_id, approval_id: a.id, outcome: "Not sent: " + msg });
      return { state: "awaiting", result: "failed", message: "It wasn't sent: " + msg };
    }
  }

  if (a.type === "email" || a.type === "message") {
    await db.from("approvals").update({ state: "approved", decided_at: now, result: "not_sent", result_detail: "No connected service; final draft kept for you to send." }).eq("id", a.id).eq("user_id", userId);
    await logActivity(db, userId, { kind: "approval", title: a.title, status: "approved", category: cat(a.type), conversation_id: a.conversation_id, approval_id: a.id, outcome: "Final draft ready. Not sent — no service is connected." });
    return { state: "approved", result: "not_sent", message: "Approved. The final draft is ready for you to send." };
  }

  // Bookings, purchases, payments, forms: no provider adapter can execute these yet.
  const detail = [a.recipient && "Where/who: " + a.recipient, a.amount != null && `Amount: ${a.currency || ""} ${a.amount}`, ...(a.details || []).map((d) => `${d.label}: ${d.value}`)].filter(Boolean).join("\n");
  const { data: t } = await db.from("tasks").insert({ user_id: userId, title: ("Complete: " + a.title).slice(0, 200), description: detail, due_at: new Date(Date.now() + 864e5).toISOString(), priority: "high", category: cat(a.type) === "Finance" ? "Bills" : cat(a.type) === "Travel" ? "Travel" : "General", remind_before_minutes: 60, conversation_id: a.conversation_id, project_id: a.project_id, source: "Approval" }).select("id").single();
  await db.from("approvals").update({ state: "approved", decided_at: now, result: "for_you", result_detail: "No provider connected; added a task for you." }).eq("id", a.id).eq("user_id", userId);
  await logActivity(db, userId, { kind: "approval", title: a.title, status: "blocked", category: cat(a.type), conversation_id: a.conversation_id, approval_id: a.id, task_id: t?.id ?? null, outcome: "Approved, not submitted — no provider is connected. Added a task for you to complete it." });
  return { state: "approved", result: "for_you", message: "Approved. Added a task for you to complete it." };
}
