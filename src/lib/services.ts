// Catalogue of services Gogo can connect to. Shared by server and client.
// "provider" is the OAuth provider adapter; null means no adapter is built yet (always shows Not connected).
export interface ServiceInfo { id: string; name: string; icon: string; provider: "google" | "microsoft" | null; does: string; perms: string[]; scopes: string[] }

export const SERVICES: Record<string, ServiceInfo> = {
  gmail: { id: "gmail", name: "Gmail", icon: "M", provider: "google", does: "Send emails you approve and find messages that need a reply.",
    perms: ["Read your email to find what needs a reply", "Send an email only after you approve it"],
    scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"] },
  google_calendar: { id: "google_calendar", name: "Google Calendar", icon: "G", provider: "google", does: "Read your schedule, spot clashes and suggest times.",
    perms: ["See your events and free time"], scopes: ["https://www.googleapis.com/auth/calendar.readonly"] },
  google_drive: { id: "google_drive", name: "Google Drive", icon: "D", provider: "google", does: "Find and read your documents, spreadsheets and PDFs.",
    perms: ["Search and read your Google Drive files (read only)"], scopes: ["https://www.googleapis.com/auth/drive.readonly"] },
  outlook: { id: "outlook", name: "Microsoft Outlook", icon: "O", provider: "microsoft", does: "Email and calendar for work accounts.",
    perms: ["Read your email and calendar", "Send an email only after you approve it"], scopes: ["Mail.Read", "Mail.Send", "Calendars.Read"] },
  whatsapp: { id: "whatsapp", name: "WhatsApp", icon: "W", provider: null, does: "Send messages you approve.", perms: ["Send a message only after you approve it"], scopes: [] },
  mobile_money: { id: "mobile_money", name: "Mobile money", icon: "₵", provider: null, does: "EcoCash, M-Pesa, MTN MoMo and others: pay bills you approve.", perms: ["See balances and bills", "Pay only after you approve each payment"], scopes: [] },
  electricity: { id: "electricity", name: "Prepaid electricity", icon: "⚡", provider: null, does: "ZESA, Eskom and other prepaid tokens, where providers allow it.", perms: ["Buy tokens only after you approve each purchase"], scopes: [] },
};
export const SERVICE_IDS = Object.keys(SERVICES);
/** Everything one Google sign-in connects. */
export const GOOGLE_SERVICES = ["gmail", "google_calendar", "google_drive"];
export const GOOGLE_PERMS = ["See your name and email address", "Read your email to find what needs a reply", "Send an email only after you approve it", "See your calendar events and free time", "Search and read your Google Drive files (read only)"];
