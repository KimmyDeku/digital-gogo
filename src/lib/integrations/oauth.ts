import "server-only";
import { env } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decrypt, encrypt, encryptionReady, randomToken } from "@/lib/server/crypto";
import { SERVICES } from "@/lib/services";

export type Provider = "google" | "microsoft";

interface ProviderConfig { authUrl: string; tokenUrl: string; clientId: string; clientSecret: string; baseScopes: string[]; extra: Record<string, string> }
function cfg(p: Provider): ProviderConfig {
  if (p === "google") return {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: "https://oauth2.googleapis.com/token",
    clientId: env.googleId(), clientSecret: env.googleSecret(), baseScopes: ["openid", "email"],
    extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  };
  const t = env.msTenant();
  return {
    authUrl: `https://login.microsoftonline.com/${t}/oauth2/v2.0/authorize`, tokenUrl: `https://login.microsoftonline.com/${t}/oauth2/v2.0/token`,
    clientId: env.msId(), clientSecret: env.msSecret(), baseScopes: ["offline_access", "User.Read"], extra: { prompt: "select_account" },
  };
}

/** Why a provider can't be used yet, or null when it is fully configured. */
export function providerProblem(p: Provider): string | null {
  const c = cfg(p);
  if (!c.clientId || !c.clientSecret) return `${p === "google" ? "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET" : "MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET"} are not set on the server.`;
  if (!encryptionReady()) return "TOKEN_ENCRYPTION_KEY is not set (32+ characters).";
  if (!supabaseAdmin()) return "SUPABASE_SERVICE_ROLE_KEY is not set.";
  return null;
}
const redirectUri = (p: Provider) => `${env.appUrl()}/api/integrations/${p}/callback`;

export async function startAuth(p: Provider, userId: string, services: string[], returnTo: string) {
  const admin = supabaseAdmin()!; const c = cfg(p); const state = randomToken();
  const { error } = await admin.from("oauth_states").insert({ state, user_id: userId, provider: p, services, return_to: returnTo });
  if (error) throw new Error(error.message);
  const scopes = new Set(c.baseScopes); services.forEach((s) => SERVICES[s]?.scopes.forEach((x) => scopes.add(x)));
  const u = new URL(c.authUrl);
  Object.entries({ client_id: c.clientId, redirect_uri: redirectUri(p), response_type: "code", scope: [...scopes].join(" "), state, ...c.extra })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}

interface TokenResponse { access_token: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string }
async function tokenRequest(p: Provider, body: Record<string, string>): Promise<TokenResponse> {
  const c = cfg(p);
  const r = await fetch(c.tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...body }), signal: AbortSignal.timeout(15_000) });
  const j = await r.json() as TokenResponse;
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || `Token request failed (${r.status})`);
  return j;
}

/** Completes the OAuth flow: verifies state, stores encrypted tokens, records connected services. */
export async function finishAuth(p: Provider, code: string, state: string) {
  const admin = supabaseAdmin()!;
  const { data: st } = await admin.from("oauth_states").select("*").eq("state", state).eq("provider", p).maybeSingle();
  if (!st) throw new Error("This sign-in link has expired. Try connecting again.");
  await admin.from("oauth_states").delete().eq("state", state);
  if (Date.now() - Date.parse(st.created_at) > 15 * 60_000) throw new Error("This sign-in took too long. Try connecting again.");

  const tok = await tokenRequest(p, { grant_type: "authorization_code", code, redirect_uri: redirectUri(p) });
  const granted = new Set((tok.scope || "").split(/\s+/).filter(Boolean));
  const email = await accountEmail(p, tok.access_token);
  const { data: prev } = await admin.from("service_tokens").select("refresh_token_enc").eq("user_id", st.user_id).eq("provider", p).maybeSingle();
  await admin.from("service_tokens").upsert({
    user_id: st.user_id, provider: p, access_token_enc: encrypt(tok.access_token),
    refresh_token_enc: tok.refresh_token ? encrypt(tok.refresh_token) : prev?.refresh_token_enc ?? null,
    expires_at: new Date(Date.now() + (tok.expires_in || 3600) * 1000).toISOString(), updated_at: new Date().toISOString(),
  });
  const connected: string[] = [], missing: string[] = [];
  for (const s of st.services as string[]) {
    const need = SERVICES[s]?.scopes || [];
    // Google reports full scope URLs; Microsoft may report short or full names.
    const ok = need.every((x) => granted.has(x) || [...granted].some((g) => g.endsWith("/" + x)) || p === "microsoft" && granted.size === 0);
    if (!ok) { missing.push(s); continue; }
    await admin.from("connected_services").upsert({ user_id: st.user_id, service: s, provider: p, account_email: email, scopes: need, status: "connected", last_error: null, connected_at: new Date().toISOString() }, { onConflict: "user_id,service" });
    connected.push(s);
  }
  return { userId: st.user_id as string, returnTo: st.return_to as string, connected, missing, email };
}

async function accountEmail(p: Provider, token: string): Promise<string | null> {
  try {
    const url = p === "google" ? "https://openidconnect.googleapis.com/v1/userinfo" : "https://graph.microsoft.com/v1.0/me";
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    const j = await r.json(); return j.email || j.mail || j.userPrincipalName || null;
  } catch { return null; }
}

/** Fresh access token for a user, refreshing it when it is about to expire. Throws when not connected. */
export async function accessToken(userId: string, p: Provider): Promise<string> {
  const admin = supabaseAdmin(); if (!admin) throw new Error("Server is missing SUPABASE_SERVICE_ROLE_KEY");
  const { data: t } = await admin.from("service_tokens").select("*").eq("user_id", userId).eq("provider", p).maybeSingle();
  if (!t) throw new Error("Not connected");
  if (t.expires_at && Date.parse(t.expires_at) - Date.now() > 90_000) return decrypt(t.access_token_enc);
  if (!t.refresh_token_enc) throw new Error("The connection has expired. Reconnect it in Settings.");
  const tok = await tokenRequest(p, { grant_type: "refresh_token", refresh_token: decrypt(t.refresh_token_enc) });
  await admin.from("service_tokens").update({
    access_token_enc: encrypt(tok.access_token), refresh_token_enc: tok.refresh_token ? encrypt(tok.refresh_token) : t.refresh_token_enc,
    expires_at: new Date(Date.now() + (tok.expires_in || 3600) * 1000).toISOString(), updated_at: new Date().toISOString(),
  }).eq("user_id", userId).eq("provider", p);
  return tok.access_token;
}

/** Removes a service; drops the provider's tokens (and revokes Google's) when no service still uses them. */
export async function disconnect(userId: string, service: string) {
  const admin = supabaseAdmin(); if (!admin) throw new Error("Server is missing SUPABASE_SERVICE_ROLE_KEY");
  const p = SERVICES[service]?.provider; if (!p) return;
  await admin.from("connected_services").delete().eq("user_id", userId).eq("service", service);
  const { count } = await admin.from("connected_services").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("provider", p);
  if (!count) {
    if (p === "google") { try { const tok = await accessToken(userId, p); await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok)}`, { method: "POST", signal: AbortSignal.timeout(8000) }); } catch { /* best effort */ } }
    await admin.from("service_tokens").delete().eq("user_id", userId).eq("provider", p);
  }
}
