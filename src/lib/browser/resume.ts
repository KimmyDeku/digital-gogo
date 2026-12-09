import "server-only";
// Carries out (or drops) a browser click the user was asked to approve.
// Fail-closed: the click happens at most once, only if the page and button are still what the user saw,
// and a click that errors is never retried automatically (it may have gone through).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Approval } from "@/lib/types";
import { trunc } from "@/lib/dates";
import { logActivity } from "@/lib/server/log";
import { BrowserError } from "./provider";
import { getBrowserProvider } from "./index";
import { hostOf, recordStep, redact, type SessionRow } from "./store";

export interface Decision { state: "approved" | "rejected" | "awaiting"; result?: string; message: string }

/** The browser session parked on this approval, if any. */
export async function sessionForApproval(db: SupabaseClient, userId: string, approvalId: string): Promise<SessionRow | null> {
  const { data } = await db.from("browser_sessions").select("*").eq("pending_approval_id", approvalId).eq("user_id", userId).maybeSingle();
  return (data as SessionRow | null) ?? null;
}

const now = () => new Date().toISOString();

/** Unparks the session. `extra` can hand it to the user instead of the agent. */
async function release(db: SupabaseClient, userId: string, s: SessionRow, extra: Record<string, unknown> = {}) {
  await db.from("browser_sessions").update({ status: "running", control: "agent", pending_approval_id: null, pending_action: null, ...extra }).eq("id", s.id).eq("user_id", userId);
}

/** Leaves a short note in the conversation so the user (and the agent, next turn) see what happened. */
async function note(db: SupabaseClient, userId: string, s: SessionRow, text: string) {
  if (!s.conversation_id) return;
  await db.from("messages").insert({ user_id: userId, conversation_id: s.conversation_id, role: "assistant", content: text, meta: { note: "Browser session update" } });
}

export async function decideBrowser(db: SupabaseClient, userId: string, a: Approval, decision: "approve" | "reject", s: SessionRow): Promise<Decision> {
  const pending = s.pending_action;
  const label = pending?.label || "that button";

  if (decision === "reject") {
    const { data: claimed } = await db.from("approvals").update({ state: "rejected", decided_at: now() }).eq("id", a.id).eq("user_id", userId).eq("state", "awaiting").select("id");
    if (!claimed?.length) return { state: "rejected", message: "This was already decided." };
    await release(db, userId, s);
    await recordStep(db, userId, s.id, { action: "approval", target: label, detail: "You said no. Not clicked.", status: "blocked" });
    await logActivity(db, userId, { kind: "approval", title: a.title, status: "rejected", conversation_id: a.conversation_id, approval_id: a.id, outcome: "You rejected it. Nothing was clicked." });
    await note(db, userId, s, `Understood. I didn't click “${trunc(label, 60)}”. The browser session is still open if you'd like me to do something else.`);
    return { state: "rejected", message: "Rejected. Nothing was clicked." };
  }

  // Claim first so a double click (or two tabs) can only ever click once.
  const { data: claimed } = await db.from("approvals").update({ state: "approved", decided_at: now(), result: "submitted", result_detail: "Clicking…" }).eq("id", a.id).eq("user_id", userId).eq("state", "awaiting").select("id");
  if (!claimed?.length) return { state: "approved", message: "This was already decided." };

  const fail = async (detail: string, toUser: boolean) => {
    await db.from("approvals").update({ result: "failed", result_detail: detail }).eq("id", a.id).eq("user_id", userId);
    await release(db, userId, s, toUser ? { status: "awaiting_user", control: "user", handover_reason: "other" } : {});
    await recordStep(db, userId, s.id, { action: "approval", target: label, detail, status: "failed" });
    await logActivity(db, userId, { kind: "approval", title: a.title, status: "failed", conversation_id: a.conversation_id, approval_id: a.id, outcome: detail });
    await note(db, userId, s, detail);
    return { state: "approved" as const, result: "failed", message: detail };
  };

  if (s.status !== "awaiting_approval" || !pending || pending.kind !== "click" || !s.provider_session_id) {
    return fail("The browser session is no longer waiting for this, so nothing was clicked.", false);
  }

  try {
    const provider = getBrowserProvider();
    const signal = AbortSignal.timeout(25_000);
    // Only click if the user would be approving the same thing they were shown.
    const page = await provider.state(s.provider_session_id, { signal });
    if (redact(page.url) !== pending.url) {
      return fail(`The page changed since you were asked (now on ${hostOf(page.url)}), so I didn't click “${trunc(label, 60)}”. Ask me again if you still want it.`, false);
    }
    if (provider.describeTarget) {
      const nowLabel = await provider.describeTarget(s.provider_session_id, pending.target, { signal });
      if (nowLabel !== pending.label) return fail(`The button changed since you were asked, so I didn't click “${trunc(label, 60)}”. Ask me again if you still want it.`, false);
    }

    let after;
    try { after = await provider.click(s.provider_session_id, pending.target, { signal }); }
    catch (e) {
      // Unknown outcome: never retry. The user checks the page themselves.
      const why = e instanceof BrowserError ? e.userMessage : (e as Error).message;
      return fail(`I tried to click “${trunc(label, 60)}”, but couldn't confirm it worked (${trunc(why, 120)}). Please check the page yourself before trying again.`, true);
    }

    const blocked = after.blocker ? { status: "awaiting_user", control: "user", handover_reason: after.blocker } : {};
    await release(db, userId, s, { current_url: redact(after.url), ...blocked });
    await recordStep(db, userId, s.id, { action: "click", target: label, detail: "Approved by you" });
    const where = hostOf(after.url);
    const detail = `Clicked “${trunc(label, 60)}”. The page is now ${trunc(after.title || where, 80)}.` + (after.blocker ? " The site now needs you to take over." : "");
    await db.from("approvals").update({ result: "submitted", result_detail: detail }).eq("id", a.id).eq("user_id", userId);
    await logActivity(db, userId, { kind: "approval", title: a.title, status: "submitted", conversation_id: a.conversation_id, approval_id: a.id, outcome: detail + " Not yet confirmed by the site." });
    await note(db, userId, s, `Done: I clicked “${trunc(label, 60)}” as you approved. ${after.blocker ? "The site now needs you to take over." : `I haven't seen a confirmation from ${where} yet, so I'll check the page before calling it finished.`}`);
    return { state: "approved", result: "submitted", message: detail };
  } catch (e) {
    const why = e instanceof BrowserError ? e.userMessage : (e as Error).message;
    return fail(`Nothing was clicked: ${trunc(why, 160)}`, false);
  }
}
