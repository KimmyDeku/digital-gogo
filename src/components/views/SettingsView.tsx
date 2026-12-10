"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useGogo } from "@/components/app/store";
import { Toggle } from "@/components/ui/bits";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import { ConnectModal, GoogleG } from "@/components/app/modals";
import { supabaseBrowser } from "@/lib/supabase/client";
import { LOCAL_MODE } from "@/lib/local/mode";
import { GOOGLE_SERVICES, SERVICES } from "@/lib/services";
import { COUNTRIES, CURRENCIES, FORM_FIELDS, LANGUAGES, TIMEZONES, type FormProfile, type Prefs } from "@/lib/types";
import { fmtDay, rel } from "@/lib/dates";

const TABS: [string, string][] = [["account", "Account"], ["personal", "Personalisation"], ["services", "Connected services"], ["notif", "Notifications"], ["privacy", "Privacy & data"], ["appearance", "Appearance"]];

export function SettingsView() {
  const g = useGogo(); const sp = useSearchParams(); const router = useRouter();
  const [tab, setTab] = useState(sp.get("tab") || "account");
  useEffect(() => {
    const ok = sp.get("connected"), err = sp.get("connect_error");
    if (!ok && !err) return;
    setTab("services"); router.replace("/settings?tab=services");
    if (ok) g.toast(`${ok.split(",").map((s) => SERVICES[s]?.name).join(" and ")} connected`);
    else g.openModal(<Modal title="Couldn’t connect" submit="OK"><p className="muted">{err!.replace(/^not_configured:\w+:/, "This server isn’t set up for that service yet: ")}</p></Modal>);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]);
  return (
    <div className="view"><div className="page-h"><h1>Settings</h1></div>
      <div className="settings">
        <nav aria-label="Settings sections">{TABS.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <div className="card" style={{ padding: 24 }}>
          {tab === "account" && <Account />}{tab === "personal" && <Personal />}{tab === "services" && <Services />}
          {tab === "notif" && <Notifications />}{tab === "privacy" && <Privacy />}{tab === "appearance" && <Appearance />}
        </div>
      </div>
    </div>
  );
}

function Account() {
  const g = useGogo(); const sb = supabaseBrowser(); const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(g.profile.full_name); const [email, setEmail] = useState(g.email);
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState("");
  const uploadAvatar = async (f?: File) => {
    if (!f) return; if (!/^image\//.test(f.type) || f.size > 5 * 1024 * 1024) { g.toast("Choose an image under 5 MB."); return; }
    setBusy("avatar");
    const path = `${g.userId}/avatar-${Date.now()}.${(f.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    const { error } = await sb.storage.from("avatars").upload(path, f, { upsert: true, contentType: f.type });
    if (error) g.toast("Couldn't upload the photo. " + error.message);
    else { await g.saveProfile({ avatar_url: sb.storage.from("avatars").getPublicUrl(path).data.publicUrl }); g.toast("Photo updated"); }
    setBusy("");
  };
  return (<>
    <h2>Account</h2>
    <div className="setrow">{g.profile.avatar_url ? <img className="avatar-lg" src={g.profile.avatar_url} alt="" /> : <div className="avatar-lg" />}
      <div className="grow"><b>Profile photo</b><small>JPEG or PNG, under 5 MB.</small></div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { uploadAvatar(e.target.files?.[0]); e.target.value = ""; }} />
      <button className="btn sm" disabled={busy === "avatar"} onClick={() => file.current?.click()}>{busy === "avatar" ? "Uploading…" : "Change photo"}</button></div>
    <form className="setrow" onSubmit={async (e) => { e.preventDefault(); await g.saveProfile({ full_name: name.trim() }); g.toast("Name saved"); }}>
      <div className="grow field" style={{ margin: 0 }}><label htmlFor="a-name">Full name</label><input className="input" id="a-name" value={name} onChange={(e) => setName(e.target.value)} /></div><button className="btn sm" style={{ alignSelf: "flex-end" }}>Save</button></form>
    <form className="setrow" onSubmit={async (e) => {
      e.preventDefault(); if (email.trim() === g.email) return; setBusy("email");
      const { error } = await sb.auth.updateUser({ email: email.trim() }, { emailRedirectTo: `${location.origin}/auth/callback?next=/settings` });
      setBusy(""); g.toast(error ? error.message : LOCAL_MODE ? "Email updated" : "Check both inboxes to confirm the change.");
    }}><div className="grow field" style={{ margin: 0 }}><label htmlFor="a-email">Email</label><input className="input" id="a-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /><span className="hint">{LOCAL_MODE ? "Used to sign in on this computer." : "Changing it sends a confirmation link."}</span></div><button className="btn sm" style={{ alignSelf: "flex-end" }} disabled={busy === "email"}>Update</button></form>
    <form className="setrow" onSubmit={async (e) => {
      e.preventDefault(); if (pw.length < 8) { g.toast("Use at least 8 characters."); return; } setBusy("pw");
      const { error } = await sb.auth.updateUser({ password: pw }); setBusy(""); setPw("");
      g.toast(error ? error.message : "Password changed");
    }}><div className="grow field" style={{ margin: 0 }}><label htmlFor="a-pw">New password</label><input className="input" id="a-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} /></div><button className="btn sm" style={{ alignSelf: "flex-end" }} disabled={busy === "pw"}>Change</button></form>
    <div className="setrow"><div className="grow"><b>Sign out</b><small>Sign out of Digital Gogo on this device.</small></div><form action="/auth/signout" method="post"><button className="btn sm"><Icon name="out" /> Sign out</button></form></div>
  </>);
}

function Personal() {
  const g = useGogo(); const p = g.prefs;
  const sel = (k: keyof Prefs, opts: (string | [string, string])[], label: string) => (
    <div className="field"><label htmlFor={`pf-${k}`}>{label}</label>
      <select className="input" id={`pf-${k}`} value={String(p[k])} onChange={(e) => g.savePrefs({ [k]: e.target.value } as Partial<Prefs>)}>
        {opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select></div>);
  const text = (k: "preferred_name" | "city", label: string, ph: string) => (
    <div className="field"><label htmlFor={`pf-${k}`}>{label}</label><input className="input" id={`pf-${k}`} defaultValue={p[k]} placeholder={ph} onBlur={(e) => e.target.value.trim() !== p[k] && g.savePrefs({ [k]: e.target.value.trim() })} /></div>);
  return (<>
    <h2>Personalisation</h2><p className="muted">Gogo uses these in every conversation.</p>
    {text("preferred_name", "What should Gogo call you?", g.profile.full_name.split(" ")[0] || "Your name")}
    <div className="two">{sel("tone", [["warm", "Warm and friendly"], ["concise", "Brief and to the point"], ["formal", "Formal"]], "Communication tone")}{sel("language", LANGUAGES, "Language")}</div>
    <div className="two">{sel("country", COUNTRIES, "Country")}{text("city", "City", "e.g. Harare")}</div>
    <div className="two">{sel("timezone", TIMEZONES.includes(p.timezone) ? TIMEZONES : [p.timezone, ...TIMEZONES], "Time zone")}{sel("currency", CURRENCIES.map(([c, n]) => [c, `${c} · ${n}`] as [string, string]), "Currency")}</div>
    {sel("date_format", [["day-first", "12 December 2026"], ["month-first", "December 12, 2026"]], "Date format")}
    <DeviceZone />
    <FxCheck />
    <FormDetails />
    <h3 style={{ fontSize: 19, marginTop: 22 }}>What Gogo remembers</h3><p className="small muted">Gogo notes lasting preferences you mention. Correct or delete anything here.</p>
    <Memories />
  </>);
}

function DeviceZone() {
  const g = useGogo(); const [dev, setDev] = useState("");
  useEffect(() => { setDev(Intl.DateTimeFormat().resolvedOptions().timeZone || ""); }, []);
  if (!dev || dev === g.prefs.timezone) return null;
  return <div className="banner">This device is set to <b>{dev}</b>, but Gogo is using <b>{g.prefs.timezone}</b> for times and reminders. <button className="btn sm" style={{ marginLeft: 6 }} onClick={() => g.savePrefs({ timezone: dev })}>Use {dev}</button></div>;
}

function FormDetails() {
  const g = useGogo(); const fp = (g.prefs.form_profile || {}) as FormProfile;
  const save = (k: keyof FormProfile, v: string) => { if ((fp[k] || "") === v.trim()) return; g.savePrefs({ form_profile: { ...fp, [k]: v.trim() } }); };
  return (<>
    <h3 style={{ fontSize: 19, marginTop: 22 }}>Personal details for forms</h3>
    <p className="small muted">When a website needs your details (signing up, signing in, bookings), Gogo fills them in from here, and asks you for anything missing. It never types passwords, verification codes or card numbers; you type those yourself in the session window. Details are sent to websites only during a task you asked for, and to the AI service when Gogo needs them for a form.</p>
    <div className="two">{FORM_FIELDS.map(([k, label]) => (
      <div className="field" key={k}><label htmlFor={`fp-${k}`}>{label}</label>
        <input className="input" id={`fp-${k}`} defaultValue={fp[k] || ""} type={k === "email" ? "email" : k === "phone" ? "tel" : "text"} autoComplete="off" onBlur={(e) => save(k, e.target.value)} /></div>))}</div>
  </>);
}

function FxCheck() {
  const g = useGogo(); const [amt, setAmt] = useState("100"); const [to, setTo] = useState(g.prefs.currency === "USD" ? "ZAR" : "USD");
  const [r, setR] = useState<{ result: number; rate: number; rate_updated: string; source: string } | null>(null); const [err, setErr] = useState("");
  return (
    <div className="field"><label>Currency converter</label>
      <form className="fx-box" onSubmit={async (e) => { e.preventDefault(); setErr(""); setR(null);
        try { setR(await g.api(`/api/fx?amount=${encodeURIComponent(amt)}&from=${g.prefs.currency}&to=${to}`)); } catch (x) { setErr((x as Error).message); } }}>
        <input className="input" type="number" step="any" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount" style={{ width: 110 }} /><span>{g.prefs.currency} to</span>
        <select className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Convert to">{CURRENCIES.map(([c]) => <option key={c}>{c}</option>)}</select><button className="btn sm">Convert</button></form>
      {r && <span className="hint">= <b>{to} {r.result.toLocaleString()}</b> at {r.rate.toPrecision(6)} · rate updated {r.rate_updated} · {r.source}</span>}
      {err && <span className="inline-err">{err}</span>}
    </div>);
}

function Memories() {
  const g = useGogo(); const [t, setT] = useState("");
  const mem = g.memories.slice().sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  return (<>
    {mem.length ? <ul className="plist">{mem.map((m) => <li key={m.id}><div className="t"><b>{m.text}</b><small>{m.source === "confirmed" ? "Confirmed by you" : "Noted by Gogo"} · {fmtDay(m.created_at, g.fmt)}</small></div>
      {m.source !== "confirmed" && <button className="btn sm ghost" onClick={() => g.update("memories", m.id, { source: "confirmed" })}>Confirm</button>}
      <button className="icon-btn" aria-label="Edit" onClick={() => g.openModal(<Modal title="Edit memory" submit="Save" onSubmit={async (fd) => { const v = String(fd.get("t") || "").trim(); if (!v) return false; await g.update("memories", m.id, { text: v.slice(0, 400), source: "confirmed" }); }}><div className="field"><label htmlFor="m-mt">What Gogo remembers</label><textarea className="input" id="m-mt" name="t" defaultValue={m.text} /></div></Modal>)}><Icon name="edit" /></button>
      <button className="icon-btn" aria-label="Delete" onClick={() => g.remove("memories", m.id)}><Icon name="trash" /></button></li>)}</ul> : <div className="empty-mini">Nothing yet.</div>}
    <form style={{ display: "flex", gap: 6, marginTop: 8 }} onSubmit={async (e) => { e.preventDefault(); if (!t.trim()) return; await g.insert("memories", { text: t.trim().slice(0, 400), source: "confirmed" }); setT(""); }}>
      <input className="input" value={t} onChange={(e) => setT(e.target.value)} placeholder="Add something Gogo should know, e.g. I prefer morning meetings" aria-label="Add a memory" /><button className="btn sm">Add</button></form>
  </>);
}

function Services() {
  const g = useGogo(); const [busy, setBusy] = useState("");
  const gconn = g.connected_services.filter((c) => GOOGLE_SERVICES.includes(c.service));
  const gEmail = gconn.find((c) => c.account_email)?.account_email;
  const gProblem = g.integrations?.google;
  const disconnect = async (ids: string[]) => {
    setBusy(ids.join()); try { for (const id of ids) { await g.api("/api/integrations/disconnect", { method: "POST", body: JSON.stringify({ service: id }) }); const c = g.connected_services.find((x) => x.service === id); if (c) g.drop("connected_services", c.id); } g.toast("Disconnected"); } catch (e) { g.toast((e as Error).message); } setBusy("");
  };
  return (<>
    <h2>Connected services</h2><p className="muted">Gogo only uses accounts you’ve connected, and asks before sending, booking or paying anything.</p>
    <div className="svc google-row"><div className="logo"><GoogleG size={22} /></div>
      <div className="grow"><b>Google account</b><div className="small muted">Gmail, Google Calendar and Google Drive, with one sign-in.</div>
        {gconn.length > 0 && <div className="acct">{gEmail ? `Signed in as ${gEmail} · ` : ""}{gconn.map((c) => SERVICES[c.service]?.name).join(", ")} connected</div>}
        {!gconn.length && gProblem && <div className="acct">Needs a one-time setup on this computer (see README → Connect your Google account)</div>}</div>
      {gconn.length ? <><span className="pill ok">Connected</span>
        {gconn.length < GOOGLE_SERVICES.length && <button className="btn sm" onClick={() => g.openModal(<ConnectModal service="gmail" returnTo="/settings" />)}>Add the rest</button>}
        <button className="btn sm" disabled={!!busy} onClick={() => disconnect(gconn.map((c) => c.service))}>Disconnect</button></>
        : <button className="btn sm google-btn" onClick={() => g.openModal(<ConnectModal service="gmail" returnTo="/settings" />)}><GoogleG size={16} /> Connect</button>}
    </div>
    {Object.values(SERVICES).filter((s) => !GOOGLE_SERVICES.includes(s.id)).map((s) => {
      const c = g.connected_services.find((x) => x.service === s.id);
      const problem = !s.provider ? "No adapter yet" : g.integrations?.[s.provider] ? "Not set up on this server" : null;
      return (
        <div className="svc" key={s.id}><div className="logo">{s.icon}</div>
          <div className="grow"><b>{s.name}</b><div className="small muted">{s.does}</div>{c && <div className="acct">{c.account_email ? `Signed in as ${c.account_email} · ` : ""}connected {rel(c.connected_at, g.fmt)}</div>}{!c && problem && <div className="acct">{problem}</div>}</div>
          {c ? <><span className="pill ok">Connected</span><button className="btn sm" disabled={busy === s.id} onClick={() => disconnect([s.id])}>Disconnect</button></>
            : <><span className="pill">Not connected</span><button className="btn sm" onClick={() => g.openModal(<ConnectModal service={s.id} returnTo="/settings" />)}>Connect</button></>}
        </div>);
    })}
    <p className="small faint" style={{ marginTop: 14 }}>Google and Microsoft use their own sign-in screens; Gogo never sees your password. WhatsApp, mobile money and prepaid electricity need provider adapters that aren’t built yet; they stay disconnected rather than pretending.</p>
  </>);
}

function Notifications() {
  const g = useGogo(); const p = g.prefs;
  const row = (k: keyof Prefs, l: string, d: string, disabled?: boolean) => <div className="setrow"><div className="grow"><b>{l}</b><small>{d}</small></div><Toggle on={!!p[k]} label={l} disabled={disabled} onChange={(v) => g.savePrefs({ [k]: v } as Partial<Prefs>)} /></div>;
  return (<>
    <h2>Notifications</h2>
    {row("notify_in_app", "In-app notifications", "The bell in your account menu.")}
    {row("notify_reminders", "Task reminders", "When a task’s reminder time arrives.")}
    {row("notify_approvals", "Approval requests", "When Gogo prepares something for you to approve.")}
    {row("notify_scheduled", "Scheduled routines", "When a routine is due or has run.")}
    {row("notify_email", "Email notifications", g.integrations?.emailNotifications ? `Also send these to ${g.email}.` : "Not available: this server has no email service set up (RESEND_API_KEY).", !g.integrations?.emailNotifications)}
  </>);
}

function Privacy() {
  const g = useGogo(); const router = useRouter();
  return (<>
    <h2>Privacy & data</h2>
    <div className="setrow"><div className="grow"><b>Connected account permissions</b><small>{g.connected_services.length ? g.connected_services.map((c) => `${SERVICES[c.service]?.name || c.service}${c.account_email ? ` (${c.account_email})` : ""}`).join(", ") : "No services are connected, so Gogo has no access to any outside account."}</small></div></div>
    <div className="setrow"><div className="grow"><b>Memory</b><small>{g.memories.length} things remembered. Review them under Personalisation.</small></div></div>
    <div className="setrow"><div className="grow"><b>Export your data</b><small>Download everything as a JSON file.</small></div><a className="btn sm" href="/api/export">Export</a></div>
    <div className="setrow"><div className="grow"><b>Delete my account</b><small>Permanently deletes your account, conversations, tasks, projects, files, routines, activity and memories, and disconnects every service. This can’t be undone.</small></div>
      <button className="btn sm danger" onClick={() => g.openModal(<Modal title="Delete your account?" submit="Delete my account" danger onSubmit={async (fd) => {
        if (String(fd.get("t")).trim() !== "DELETE") { g.toast("Type DELETE to confirm."); return false; }
        try { await g.api("/api/account", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) }); router.replace("/login?error=" + encodeURIComponent("Your account has been deleted.")); }
        catch (e) { g.toast((e as Error).message); return false; }
      }}><p className="muted">Everything in Digital Gogo is erased permanently.</p><div className="field"><label htmlFor="m-del">Type DELETE to confirm</label><input className="input" id="m-del" name="t" autoComplete="off" /></div></Modal>)}>Delete account</button></div>
  </>);
}

function Appearance() {
  const g = useGogo();
  return (<><h2>Appearance</h2><div className="setrow"><div className="grow"><b>Theme</b><small>System follows your device setting.</small></div>
    <div className="seg" role="radiogroup" aria-label="Theme">{([["light", "Light"], ["dark", "Dark"], ["system", "System"]] as const).map(([v, l]) => <button key={v} role="radio" aria-checked={g.prefs.theme === v} className={g.prefs.theme === v ? "on" : ""} onClick={() => g.savePrefs({ theme: v })}>{l}</button>)}</div></div></>);
}
