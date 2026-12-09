// Server-side environment access. Import only from server code.
import "server-only";

const get = (k: string) => (process.env[k] || "").trim();

export const env = {
  supabaseUrl: () => get("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnon: () => get("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  serviceRole: () => get("SUPABASE_SERVICE_ROLE_KEY"),
  appUrl: () => (get("NEXT_PUBLIC_APP_URL") || "http://localhost:3000").replace(/\/$/, ""),
  aiProvider: () => (get("AI_PROVIDER") || "anthropic") as "anthropic" | "openai",
  anthropicKey: () => get("ANTHROPIC_API_KEY"),
  anthropicBase: () => get("ANTHROPIC_BASE_URL"),
  anthropicModel: () => get("ANTHROPIC_MODEL") || "claude-sonnet-5-5",
  openaiKey: () => get("OPENAI_API_KEY"),
  openaiBase: () => (get("OPENAI_BASE_URL") || "https://api.openai.com/v1").replace(/\/$/, ""),
  openaiModel: () => get("OPENAI_MODEL"),
  browserProvider: () => get("BROWSER_PROVIDER").toLowerCase(),
  browserProvider: () => get("BROWSER_PROVIDER").toLowerCase(),
  tokenKey: () => get("TOKEN_ENCRYPTION_KEY"),
  cronSecret: () => get("CRON_SECRET"),
  googleId: () => get("GOOGLE_CLIENT_ID"),
  googleSecret: () => get("GOOGLE_CLIENT_SECRET"),
  msId: () => get("MICROSOFT_CLIENT_ID"),
  msSecret: () => get("MICROSOFT_CLIENT_SECRET"),
  msTenant: () => get("MICROSOFT_TENANT") || "common",
  tavilyKey: () => get("TAVILY_API_KEY"),
  resendKey: () => get("RESEND_API_KEY"),
  emailFrom: () => get("EMAIL_FROM"),
  demoEnabled: () => get("DEMO_MODE") !== "off",
};
