"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { LOCAL_MODE } from "@/lib/local/mode";

const origin = () => (typeof window !== "undefined" ? window.location.origin : "");
const nicer = (m: string) =>
  /invalid login/i.test(m) ? "That email and password don't match. Try again or reset your password." :
  /email not confirmed/i.test(m) ? "Confirm your email first. Check your inbox for the link we sent." :
  /already registered|already exists/i.test(m) ? "There's already an account with that email. Sign in instead." :
  /rate limit/i.test(m) ? "Too many attempts. Wait a minute and try again." :
  /provider is not enabled/i.test(m) ? "Google sign-in isn't switched on for this app yet. Use email and password." : m;

function Field(p: { id: string; label: string; type?: string; value: string; set: (v: string) => void; auto?: string; hint?: string; min?: number }) {
  return (
    <div className="field">
      <label htmlFor={p.id}>{p.label}</label>
      <input id={p.id} className="input" type={p.type || "text"} value={p.value} onChange={(e) => p.set(e.target.value)} autoComplete={p.auto} required minLength={p.min} />
      {p.hint && <span className="hint">{p.hint}</span>}
    </div>
  );
}
function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  if (LOCAL_MODE) return null;
  return (<>
    <button type="button" className="btn wide" disabled={busy} onClick={async () => {
      setBusy(true); setErr("");
      const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin()}/auth/callback?next=${encodeURIComponent(next)}` } });
      if (error) { setErr(nicer(error.message)); setBusy(false); }
    }}><span className="g-logo" aria-hidden="true">G</span> Continue with Google</button>
    {err && <p className="form-error" role="alert">{err}</p>}
  </>);
}
const Or = () => (LOCAL_MODE ? null : <div className="or"><span>or</span></div>);
const LocalNote = () => (LOCAL_MODE ? <p className="form-ok">Running locally: your account and data are saved on this computer. No database setup needed.</p> : null);

export function LoginForm({ demo = false }: { demo?: boolean }) {
  const router = useRouter(); const sp = useSearchParams();
  const next = sp.get("next") && sp.get("next")!.startsWith("/") && !sp.get("next")!.startsWith("//") ? sp.get("next")! : "/home";
  const [email, setEmail] = useState(""); const [pw, setPw] = useState("");
  const [err, setErr] = useState(sp.get("error") || ""); const [busy, setBusy] = useState(false);
  return (
    <>
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password: pw });
      if (error) { setErr(nicer(error.message)); setBusy(false); return; }
      router.replace(next); router.refresh();
    }}>
      <h1>Welcome back</h1>
      <p className="muted">Sign in to pick up where you left off.</p>
      {sp.get("signed_out") && <p className="form-ok">You’ve signed out.</p>}
      {sp.get("reset") && <p className="form-ok">Your password was changed. Sign in with the new one.</p>}
      {sp.get("expired") && <p className="form-ok">Please sign in again.</p>}
      <LocalNote />
      <GoogleButton next={next} /><Or />
      <Field id="email" label="Email" type="email" value={email} set={setEmail} auto="email" />
      <Field id="password" label="Password" type="password" value={pw} set={setPw} auto="current-password" />
      <div className="auth-row"><Link href="/forgot-password">Forgot your password?</Link></div>
      {err && <p className="form-error" role="alert">{err}</p>}
      <button className="btn primary wide" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      <p className="auth-switch">New to Digital Gogo? <Link href="/signup">Create an account</Link></p>
    </form>
    {demo && (<form action="/auth/demo" method="post"><Or /><button className="btn wide">Skip sign in (demo)</button></form>)}
    </>
  );
}

export function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [pw, setPw] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  if (sent) return (<div><h1>Check your email</h1><p className="muted">We sent a confirmation link to <b>{email}</b>. Open it to finish creating your account.</p><p className="auth-switch"><Link href="/login">Back to sign in</Link></p></div>);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw.length < 8) { setErr("Use at least 8 characters for your password."); return; }
      setBusy(true);
      const { data, error } = await supabaseBrowser().auth.signUp({ email: email.trim(), password: pw, options: { data: { full_name: name.trim() }, emailRedirectTo: `${origin()}/auth/callback?next=/home` } });
      if (error) { setErr(nicer(error.message)); setBusy(false); return; }
      if (data.session) { router.replace("/home"); router.refresh(); } else { setSent(true); setBusy(false); }
    }}>
      <h1>Create your account</h1>
      <p className="muted">Gogo keeps track of bills, follow-ups, trips and reminders, and asks before anything is sent, booked or paid.</p>
      <LocalNote />
      <GoogleButton next="/home" /><Or />
      <Field id="name" label="Your name" value={name} set={setName} auto="name" />
      <Field id="email" label="Email" type="email" value={email} set={setEmail} auto="email" />
      <Field id="password" label="Password" type="password" value={pw} set={setPw} auto="new-password" hint="At least 8 characters." min={8} />
      {err && <p className="form-error" role="alert">{err}</p>}
      <button className="btn primary wide" disabled={busy}>{busy ? "Creating your account…" : "Create account"}</button>
      <p className="auth-switch">Already have an account? <Link href="/login">Sign in</Link></p>
    </form>
  );
}

export function ForgotForm() {
  if (LOCAL_MODE) return (<div><h1>Reset your password</h1><p className="muted">Password reset emails need Supabase. In local mode your account lives on this computer: if you’ve forgotten the password, create a new account, or delete the <code className="code">.data</code> folder to start fresh.</p><p className="auth-switch"><Link href="/login">Back to sign in</Link></p></div>);
  return <ForgotEmailForm />;
}
function ForgotEmailForm() {
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  if (sent) return (<div><h1>Check your email</h1><p className="muted">If there’s an account for <b>{email}</b>, a link to reset your password is on its way.</p><p className="auth-switch"><Link href="/login">Back to sign in</Link></p></div>);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${origin()}/auth/callback?next=/reset-password` });
      if (error) { setErr(nicer(error.message)); setBusy(false); return; }
      setSent(true);
    }}>
      <h1>Reset your password</h1>
      <p className="muted">Enter your email and we’ll send you a link.</p>
      <Field id="email" label="Email" type="email" value={email} set={setEmail} auto="email" />
      {err && <p className="form-error" role="alert">{err}</p>}
      <button className="btn primary wide" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
      <p className="auth-switch"><Link href="/login">Back to sign in</Link></p>
    </form>
  );
}

export function ResetForm() {
  const router = useRouter();
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw.length < 8) { setErr("Use at least 8 characters."); return; }
      if (pw !== pw2) { setErr("The two passwords don't match."); return; }
      setBusy(true);
      const sb = supabaseBrowser();
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) { setErr(/session/i.test(error.message) ? "This reset link has expired. Request a new one." : nicer(error.message)); setBusy(false); return; }
      await sb.auth.signOut(); router.replace("/login?reset=1");
    }}>
      <h1>Choose a new password</h1>
      <Field id="pw" label="New password" type="password" value={pw} set={setPw} auto="new-password" min={8} />
      <Field id="pw2" label="Confirm new password" type="password" value={pw2} set={setPw2} auto="new-password" min={8} />
      {err && <p className="form-error" role="alert">{err}</p>}
      <button className="btn primary wide" disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
    </form>
  );
}
