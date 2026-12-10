// Shared domain types (mirror supabase/migrations/0001_init.sql)
export type Priority = "low" | "medium" | "high";
export type Recurrence = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "custom";
export type StepStatus = "pending" | "in_progress" | "completed" | "waiting" | "blocked" | "failed";
export type ActivityStatus = "suggested" | "drafted" | "awaiting_approval" | "approved" | "rejected" | "in_progress" | "submitted" | "confirmed" | "completed" | "scheduled" | "blocked" | "failed";

export interface Profile { id: string; full_name: string; avatar_url: string | null }
export interface Prefs {
  user_id: string; preferred_name: string; tone: "warm" | "concise" | "formal"; language: string; country: string; city: string;
  timezone: string; currency: string; date_format: "day-first" | "month-first"; theme: "light" | "dark" | "system";
  notify_in_app: boolean; notify_email: boolean; notify_reminders: boolean; notify_approvals: boolean; notify_scheduled: boolean;
  panels: string[]; panel_options: Record<string, { count?: number }>; onboarded: boolean; form_profile?: FormProfile;
}
export interface Memory { id: string; user_id: string; text: string; source: "confirmed" | "inferred"; created_at: string }
export interface Decision { id: string; text: string; at: string }
export interface Milestone { id: string; text: string; due: string | null; done: boolean }
export interface Project {
  id: string; user_id: string; name: string; purpose: string; next_step: string; status: "active" | "on hold" | "done";
  archived: boolean; decisions: Decision[]; milestones: Milestone[]; created_at: string; updated_at: string;
}
export interface ProjectFile { id: string; user_id: string; project_id: string; name: string; size_bytes: number; mime_type: string; storage_path: string; extracted_text: string | null; created_at: string }
export interface Conversation { id: string; user_id: string; project_id: string | null; title: string; created_at: string; updated_at: string }
export interface Attachment { name: string; kind: "image" | "text" | "pdf" | "file"; mediaType?: string; excerpt?: string }
export interface FormProfile { first_name?: string; last_name?: string; email?: string; phone?: string; date_of_birth?: string; address?: string; city?: string; postcode?: string; country?: string; username?: string }
export const FORM_FIELDS: [keyof FormProfile, string][] = [["first_name", "First name"], ["last_name", "Last name"], ["email", "Email"], ["phone", "Phone number"], ["username", "Usual username"], ["date_of_birth", "Date of birth"], ["address", "Street address"], ["city", "City"], ["postcode", "Postcode"], ["country", "Country"]];
export interface Ref { kind: "task" | "approval" | "automation" | "project" | "connect" | "memory" | "handover"; id: string; label?: string }
export interface SessionField { label: string; value: string }
export interface SessionResult { summary: string; highlights: { title: string; detail?: string; url?: string }[]; questions: string[]; url: string; title: string; finishedAt: string }
export interface BrowserSession {
  sid: string; kind: "flights" | "hotels" | "shopping" | "search" | "form" | "email" | "live"; type?: "email" | "message"; via?: string; title: string; url: string; fields: SessionField[];
  /** Live sessions: "completed" once the task is done and the browser has been closed. */ status?: "live" | "completed";
  /** What the finished session found, shown in its window with Gogo's follow-up questions. */ result?: SessionResult;
  /** The finished session this one carries on from. */ resumedFrom?: string;
}
export interface RunStep { id: string; label: string; status: StepStatus; detail?: string }
export interface MessageMeta {
  refs?: Ref[]; sessions?: BrowserSession[]; run?: { title: string; status: "done" | "waiting" | "failed" | "stopped"; steps: RunStep[] };
  sources?: { title: string; url: string }[]; error?: string; note?: string;
}
export interface Message { id: string; user_id: string; conversation_id: string; role: "user" | "assistant"; content: string; attachments: Attachment[]; meta: MessageMeta; created_at: string }
export interface Task {
  id: string; user_id: string; project_id: string | null; conversation_id: string | null; title: string; description: string;
  due_at: string | null; priority: Priority; category: string; recurrence: Recurrence; recurrence_interval: number; recurrence_unit: "day" | "week" | "month";
  remind_before_minutes: number | null; reminded_at: string | null; status: "open" | "done"; completed_at: string | null; last_done_at: string | null;
  source: string; created_at: string; updated_at: string;
}
export interface Automation {
  id: string; user_id: string; conversation_id: string | null; name: string; description: string; instructions: string; required_inputs: string[];
  trigger: "schedule" | "manual"; frequency: "daily" | "weekly" | "monthly"; day_of_week: number; day_of_month: number; time_of_day: string;
  permission: "draft_only" | "ask_first"; active: boolean; confirmed: boolean; next_run_at: string | null; last_run_at: string | null; due_noted_at: string | null; created_at: string; updated_at: string;
}
export interface ApprovalDetail { label: string; value: string }
export interface Approval {
  id: string; user_id: string; conversation_id: string | null; project_id: string | null;
  type: "email" | "message" | "booking" | "purchase" | "payment" | "form" | "publish" | "cancel" | "other";
  title: string; recipient: string; subject: string; body: string; amount: number | null; currency: string | null; details: ApprovalDetail[]; consequence: string; via: string | null;
  state: "awaiting" | "approved" | "rejected"; result: "not_sent" | "for_you" | "submitted" | "confirmed" | "failed" | null; result_detail: string | null; external_id: string | null;
  decided_at: string | null; created_at: string; updated_at: string;
}
export interface Activity {
  id: string; user_id: string; kind: string; title: string; status: ActivityStatus; category: string; outcome: string;
  conversation_id: string | null; task_id: string | null; project_id: string | null; approval_id: string | null; created_at: string;
}
export interface Notification { id: string; user_id: string; title: string; body: string; link: string | null; read: boolean; created_at: string }
export interface ConnectedService { id: string; user_id: string; service: string; provider: string; account_email: string | null; scopes: string[]; status: "connected" | "error"; last_error: string | null; connected_at: string }

export const CATEGORIES = ["General", "Bills", "Follow-up", "Travel", "Work", "Family", "Health", "Finance", "Home", "Business"] as const;
export const CURRENCIES: [string, string][] = [["USD", "US dollar"], ["ZAR", "South African rand"], ["ZiG", "Zimbabwe Gold"], ["BWP", "Botswana pula"], ["KES", "Kenyan shilling"], ["NGN", "Nigerian naira"], ["GHS", "Ghanaian cedi"], ["GBP", "British pound"], ["EUR", "Euro"], ["AED", "UAE dirham"]];
export const COUNTRIES = ["Zimbabwe", "South Africa", "Botswana", "Kenya", "Nigeria", "Ghana", "Zambia", "Namibia", "Mozambique", "Malawi", "Tanzania", "Uganda", "Rwanda", "Ethiopia", "Egypt", "United Kingdom", "United States", "United Arab Emirates", "Other"];
export const TIMEZONES = ["Africa/Harare", "Africa/Johannesburg", "Africa/Gaborone", "Africa/Lusaka", "Africa/Maputo", "Africa/Nairobi", "Africa/Lagos", "Africa/Accra", "Africa/Cairo", "Africa/Addis_Ababa", "Africa/Kigali", "Europe/London", "Europe/Paris", "Asia/Dubai", "America/New_York"];
export const LANGUAGES = ["English", "Shona", "Ndebele", "Zulu", "Xhosa", "Swahili", "Yoruba", "Igbo", "Hausa", "Twi", "Setswana", "French", "Portuguese", "Afrikaans"];
