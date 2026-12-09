// Demo mode: a no-login, no-database sandbox. Everything lives in the browser (localStorage) and nothing is sent anywhere.
// Switched on by the "Skip sign in (demo)" button, which sets the DEMO_COOKIE.
import type { Activity, Approval, Automation, Conversation, Memory, Message, Notification, Prefs, Profile, Project, Task } from "@/lib/types";
import type { Tables, TableName } from "@/components/app/store";

export const DEMO_COOKIE = "gogo-demo";
export const DEMO_USER_ID = "00000000-0000-4000-8000-00000000d3a0";
export const DEMO_EMAIL = "demo@digitalgogo.local";
export const DEMO_STORAGE_KEY = "gogo-demo-v1";

const iso = (offsetMin: number) => new Date(Date.now() + offsetMin * 60_000).toISOString();
const id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
export const newId = id;

export const demoProfile = (): Profile => ({ id: DEMO_USER_ID, full_name: "Demo User", avatar_url: null });
export const demoPrefs = (): Prefs => ({
  user_id: DEMO_USER_ID, preferred_name: "Demo", tone: "warm", language: "English", country: "Zimbabwe", city: "Harare", timezone: "Africa/Harare",
  currency: "USD", date_format: "day-first", theme: "system", notify_in_app: true, notify_email: false, notify_reminders: true, notify_approvals: true, notify_scheduled: true,
  panels: ["today", "priority", "followups", "bills", "travel", "reminders"], panel_options: {}, onboarded: true,
});

const task = (p: Partial<Task> & { title: string }): Task => ({
  id: id(), user_id: DEMO_USER_ID, project_id: null, conversation_id: null, description: "", due_at: null, priority: "medium", category: "General", recurrence: "none",
  recurrence_interval: 1, recurrence_unit: "day", remind_before_minutes: null, reminded_at: null, status: "open", completed_at: null, last_done_at: null, source: "demo",
  created_at: iso(-2000), updated_at: iso(-2000), ...p,
});

export function demoData(): { data: Tables; messages: Record<string, Message[]> } {
  const projectId = id(), convId = id();
  const projects: Project[] = [{
    id: projectId, user_id: DEMO_USER_ID, name: "Victoria Falls family trip", purpose: "Plan a four-day family trip to Victoria Falls in the school holidays.", next_step: "Choose a hotel and book flights",
    status: "active", archived: false, decisions: [{ id: id(), text: "Travel by air, return on a Sunday.", at: iso(-4000) }],
    milestones: [{ id: id(), text: "Pick travel dates", due: null, done: true }, { id: id(), text: "Book flights", due: null, done: false }, { id: id(), text: "Book hotel", due: null, done: false }],
    created_at: iso(-6000), updated_at: iso(-300),
  }];
  const tasks: Task[] = [
    task({ title: "Pay the electricity bill", category: "Bills", priority: "high", due_at: iso(180) }),
    task({ title: "Call the insurance broker", category: "Follow-up", due_at: iso(-600), priority: "high" }),
    task({ title: "Renew car licence", category: "Home", due_at: iso(60 * 24 * 5) }),
    task({ title: "Compare flight prices to Victoria Falls", category: "Travel", project_id: projectId, due_at: iso(60 * 24 * 2) }),
    task({ title: "Send the school fees receipt", category: "Family", status: "done", completed_at: iso(-120), due_at: iso(-300) }),
  ];
  const automations: Automation[] = [{
    id: id(), user_id: DEMO_USER_ID, conversation_id: null, name: "Monday money check", description: "Weekly look at bills due this week.", instructions: "List bills due in the next 7 days and remind me to pay them.",
    required_inputs: [], trigger: "schedule", frequency: "weekly", day_of_week: 1, day_of_month: 1, time_of_day: "08:00", permission: "draft_only", active: true, confirmed: true,
    next_run_at: iso(60 * 24 * 3), last_run_at: null, due_noted_at: null, created_at: iso(-5000), updated_at: iso(-5000),
  }];
  const approvals: Approval[] = [{
    id: id(), user_id: DEMO_USER_ID, conversation_id: convId, project_id: null, type: "email", title: "Email to Safari Lodge enquiring about family rooms", recipient: "bookings@safarilodge.example",
    subject: "Family room availability, 12–16 December", body: "Hello,\n\nWe are a family of four and would like to know whether you have a family room available from 12 to 16 December. Could you share rates and what is included?\n\nKind regards,\nDemo",
    amount: null, currency: null, details: [], consequence: "This email will be sent from your connected account.", via: null, state: "awaiting", result: null, result_detail: null, external_id: null, decided_at: null, created_at: iso(-45), updated_at: iso(-45),
  }];
  const activity_logs: Activity[] = [
    { id: id(), user_id: DEMO_USER_ID, kind: "approval", title: "Drafted an email to Safari Lodge", status: "awaiting_approval", category: "Travel", outcome: "Waiting for your approval", conversation_id: convId, task_id: null, project_id: null, approval_id: approvals[0].id, created_at: iso(-45) },
    { id: id(), user_id: DEMO_USER_ID, kind: "task", title: "Added task: Pay the electricity bill", status: "completed", category: "Bills", outcome: "Due today", conversation_id: null, task_id: tasks[0].id, project_id: null, approval_id: null, created_at: iso(-200) },
    { id: id(), user_id: DEMO_USER_ID, kind: "research", title: "Compared three hotels in Victoria Falls", status: "completed", category: "Travel", outcome: "Summary in chat", conversation_id: convId, task_id: null, project_id: projectId, approval_id: null, created_at: iso(-300) },
  ];
  const notifications: Notification[] = [{ id: id(), user_id: DEMO_USER_ID, title: "Welcome to the Digital Gogo demo", body: "Everything here is sample data that stays in your browser.", link: null, read: false, created_at: iso(-5) }];
  const memories: Memory[] = [
    { id: id(), user_id: DEMO_USER_ID, text: "Prefers morning flights and aisle seats.", source: "confirmed", created_at: iso(-9000) },
    { id: id(), user_id: DEMO_USER_ID, text: "Pays bills on the last working day of the month.", source: "inferred", created_at: iso(-8000) },
  ];
  const conversations: Conversation[] = [{ id: convId, user_id: DEMO_USER_ID, project_id: projectId, title: "Hotels in Victoria Falls", created_at: iso(-320), updated_at: iso(-45) }];
  const m = (role: "user" | "assistant", content: string, at: number, meta: Message["meta"] = {}): Message => ({ id: id(), user_id: DEMO_USER_ID, conversation_id: convId, role, content, attachments: [], meta, created_at: iso(at) });
  const messages = { [convId]: [
    m("user", "Find three affordable family hotels in Victoria Falls for 12–16 December.", -320),
    m("assistant", "Here are three family-friendly options (sample data, not live-checked):\n\n- **Safari Lodge**: family rooms, breakfast included\n- **Falls Guest House**: self-catering, close to the park\n- **Riverside Inn**: pool and kids’ activities\n\nI drafted an enquiry to Safari Lodge. It’s waiting for your approval.", -300, { refs: [{ kind: "approval", id: approvals[0].id }] }),
  ] };
  return { data: { conversations, projects, tasks, automations, approvals, activity_logs, notifications, memories, connected_services: [], project_files: [] }, messages };
}

/** Defaults the database would normally fill in on insert. */
export function demoInsert(t: TableName, row: Record<string, unknown>): Record<string, unknown> {
  const now = new Date().toISOString();
  const base: Record<string, Record<string, unknown>> = {
    tasks: { description: "", due_at: null, priority: "medium", category: "General", recurrence: "none", recurrence_interval: 1, recurrence_unit: "day", remind_before_minutes: null, reminded_at: null, status: "open", completed_at: null, last_done_at: null, source: "user", project_id: null, conversation_id: null },
    projects: { purpose: "", next_step: "", status: "active", archived: false, decisions: [], milestones: [] },
    conversations: { project_id: null },
    automations: { description: "", required_inputs: [], active: false, confirmed: false, next_run_at: null, last_run_at: null, due_noted_at: null, conversation_id: null },
    notifications: { body: "", link: null, read: false },
    activity_logs: { category: "General", outcome: "", conversation_id: null, task_id: null, project_id: null, approval_id: null },
    memories: { source: "confirmed" },
  };
  return { ...(base[t] || {}), id: id(), user_id: DEMO_USER_ID, created_at: now, updated_at: now, ...row };
}
