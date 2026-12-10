# Digital Gogo

**Wisdom at your fingertips.** A personal AI assistant that organises everyday life, shows its work, asks before anything consequential, and reports honestly when it's done.

Built with Next.js 16 (App Router, TypeScript), Tailwind CSS 4, Supabase (Postgres, Auth, Storage, Realtime) and a configurable model provider (Anthropic Claude by default, or any OpenAI-compatible API).

---

## What works

| Area | What you get |
| --- | --- |
| **Accounts** | Email + password sign-up and sign-in, Google sign-in (via Supabase), email confirmation, forgot/reset password, sign-out, change name/email/password/photo, delete account. Sessions persist via secure cookies; every app route is protected. |
| **Chat** | Persistent conversations, streaming replies, a "Reading… / Read" receipt, an expandable execution trace with real step statuses, rich cards (itinerary, comparison, checklist, research summary, calendar), image/text/PDF attachments, voice input (Web Speech API), conversation list, rename and delete. |
| **Agent backend** | Server-side tool loop: context retrieval → planning → tool selection → execution → approval checkpoints → verification → result → activity logging. Tools are fixed server functions with zod-validated inputs, timeouts and retries. Model output is never executed as code. |
| **Session window** | Website tasks (flights, hotels, shopping, forms) open a session window with a session ID, live-typed fields, Plan / minimise / close and a real link for live results. Emails and messages open a compose window that types the draft and stops before Send. |
| **Approvals** | Approve / Edit / Reject cards for emails, messages, bookings, purchases, payments, forms. With Gmail or Outlook connected, approving **really sends** the email and then **verifies** it reached the Sent folder ("Confirmed"). Without a connection it is honestly recorded as "Approved · not sent". |
| **Connected services** | Real OAuth for Gmail, Google Calendar and Outlook (mail + calendar). Tokens are AES-256-GCM encrypted and readable only by the server. Disconnect revokes access. Services without an adapter (WhatsApp, mobile money, prepaid electricity) show a clear disconnected state. |
| **Chat (the start page)** | Opens straight onto a new conversation: a greeting for the time of day, suggested prompts, and a short "Needs your attention" list (approvals waiting, due routines, overdue tasks). |
| **Recents** | Every past conversation, saved and grouped by Today, Yesterday, Previous 7 days, Previous 30 days and then by month. Search, rename and delete from the list. A panel beside the chat on wide screens (hide or show it with the clock button at the top left), a slide-in drawer on smaller screens. |
| **Projects** | Create, rename, archive, delete; private file uploads (text, CSV, JSON and PDF are read by Gogo); project-scoped conversations that never mix with other projects; milestones; decisions; pending approvals. |
| **Tasks & routines** | Tasks with due date/time, priority, category, reminders, and recurrence (daily, weekdays, weekly, monthly, custom every N days/weeks/months). Reusable routines with instructions, required inputs, trigger, schedule, permission level, and an explicit on/off confirmation. |
| **Reminders & schedules** | Delivered in-app (and by email if enabled) by a scheduled job (`/api/cron`) and, while the app is open, by a per-user tick. Due routines run server-side on schedule; anything consequential still waits for approval. |
| **Activity** | Every action with honest statuses: Suggested, Drafted, Awaiting approval, Approved, Rejected, In progress, Submitted, Confirmed, Blocked, Failed. Filter by date, category, status; every entry links to its conversation, task or project. |
| **Settings** | Account, personalisation (name, tone, language, country, city, time zone, currency, date format), live currency converter with rate timestamp, memory review (confirm/edit/delete), connected services, notification toggles, export all data (JSON), delete account, light/dark/system theme. |
| **African context** | Currencies USD, ZAR, ZiG, BWP, KES, NGN, GHS, GBP, EUR, AED; African time zones and countries; live exchange rates from open.er-api.com with timestamps (ZiG is looked up as ZWG). Integrations are modular adapters so local providers can be added. |
| **Design** | Hark-inspired: live time-of-day sky, frosted glass, floating Chat/Projects tabs, big clock in chat, collapsible side navigation, mobile bottom tabs, light and dark themes, the Digital Gogo palette and a restrained Great Zimbabwe chevron motif. |

## Real web browsing

The session window is a live picture of Gogo's browser: Chrome sends a new frame whenever the page changes, so movement is smooth and nothing on the page is paused to take screenshots. Your own clicks, typing and scrolling go straight to the page and show at once. Ads, trackers and videos aren't loaded, so pages open and read faster, and the browser starts in the background while Gogo is still thinking.

Gogo has its own browser. When you ask it to find flights, hotels, prices or anything else on the web, it drives a real browser with Playwright, and the session window in chat shows that browser's screen live: what it's typing, what it clicks, each step in **Plan**. It then reads the actual page and reports what it saw (for example a comparison card of flights and prices), with links to the pages.

- **No install on Windows:** Gogo uses the Microsoft Edge (or Google Chrome) already on your computer. On a Mac or Linux it uses Chrome/Edge if installed; otherwise run `npx playwright install chromium` once.
- **Safety:** each conversation gets a private browser with no logins or saved cookies. Gogo refuses to type passwords, card numbers or other secrets, never presses pay / buy / final booking buttons, and won't open addresses on your own computer or local network. When you want to book or buy, it prepares an approval with the option, price and link, and you complete the payment yourself. Text on web pages is treated as data, never as instructions.
- **It does the task itself:** "open YouTube", "search for…", "fill in this form with…", "click…": Gogo does it straight away in its browser. It fills whole forms in one step (including pop-up fields like Google Flights' "Where from?", picking the suggestion), presses keys, goes back, and reads results.
- **Fast:** it moves on as soon as a page stops changing instead of waiting for every network request, so most steps take well under a second. The window refreshes about three times a second while Gogo works.
- **You can use the window too:** click on the page to click it, type to type into it (paste works), scroll with the mouse wheel, press `Ctrl + A` to select inside the page, use **Back**, or type an address or search words into the address bar. Handy for passwords, CAPTCHAs or paying, which Gogo leaves to you.
- **Works like a careful person:** it types into a site's own search box, uses the site's sort and filter options, opens the top 2–3 options to check them, then recommends the best for what you care about (and says why).
- **Signing in and signing up:** when a site needs an account, Gogo works out whether it's a sign-in or sign-up page and asks you which you want if it isn't clear (or offers to continue as a guest). It fills in your name, email, phone and address from **Settings → Personalisation → Personal details for forms**, asks you for anything missing, and can save what you tell it. It never types passwords, verification codes or card numbers: the session window turns gold and says **"Your turn"**, you type it in the window yourself and tap **I'm done**, and Gogo carries on. It asks you before pressing a final "Create account" button.
- **Watch it in a real window (optional):** add `BROWSER_SHOW=1` to `.env.local` to see the browser on your screen too.
- **Turn it off:** `BROWSING=off`. Some sites block automated browsers or show CAPTCHAs; Gogo says so and tries another source.
- Browsing needs a server that can run a browser (your own computer, a VM, Render, Railway…). Serverless hosts such as Vercel can't; there Gogo falls back to the preview window with a live-search link.

## Honest limits (by design)

- **Gogo finds and compares, you pay.** It browses for real but stops before payment or final booking, by design.
- **Bookings, purchases and payments can't be executed** until a provider adapter exists. Approving one records your decision and creates a task for you to complete it.
- **WhatsApp, mobile money and prepaid electricity** have no adapters yet, so they always show "Not connected". See *Adding a service adapter* below.
- **Live web research** needs a `TAVILY_API_KEY`. Without it, Gogo answers from its own knowledge and labels research "not live-checked".

---

## Quick start (no setup needed)

```bash
npm install
npm run dev
```

Open http://localhost:3000, choose **Create an account**, and you're in. That's all.

With no Supabase settings, Digital Gogo runs in **local mode**:

- Accounts, conversations, tasks, projects and uploaded files are saved on your computer in the `.data` folder (passwords are hashed; sessions use a signed cookie).
- Each account only sees its own data, as in the Supabase version (`npm run test:local` checks this).
- Google sign-in and password-reset emails need Supabase, so they're hidden. Change your password in Settings.
- To start fresh, stop the app and delete the `.data` folder.

With no AI key, Gogo runs in **preview mode**. It recognises a few kinds of request (flights, hotels, reminders, emails, currency conversion, projects, "plan my week") and uses the real tools for them, so the session window, tasks, connect cards, approvals and activity log all work. Every reply is labelled as scripted. For real answers to anything, add an AI key:

```bash
echo "ANTHROPIC_API_KEY=your-key" > .env.local   # then restart npm run dev
```

Local mode is meant for trying Gogo on one computer. For a hosted, multi-user deployment, use Supabase as below; the app switches automatically when the Supabase settings are present (restart after adding them).

## Setup with Supabase (for hosting)

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Run the migrations in order: open **SQL Editor**, paste `supabase/migrations/0001_init.sql` and run it, then do the same with `0002_form_profile.sql`. (Or with the Supabase CLI: `supabase link` then `supabase db push`.)
3. **Authentication → URL Configuration**: set **Site URL** to your app URL (e.g. `http://localhost:3000`) and add `http://localhost:3000/auth/callback` (plus your production URL's `/auth/callback`) to **Redirect URLs**.
4. *(Optional)* **Authentication → Providers → Google**: enable it to show "Continue with Google" sign-in. (This is separate from connecting Gmail.)
5. Copy the project URL, anon key and service-role key from **Project Settings → API**.

### 2. Environment

```bash
cp .env.example .env.local
```

Fill in at least:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `ANTHROPIC_API_KEY` (or `AI_PROVIDER=openai` with `OPENAI_API_KEY` and `OPENAI_MODEL`)
- `TOKEN_ENCRYPTION_KEY` (`openssl rand -base64 32`)
- `CRON_SECRET` (any long random string)
- `NEXT_PUBLIC_APP_URL`

Everything else is optional; each integration stays "Not connected" until configured.

### 3. Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start   # production
npm test           # RLS isolation + agent loop tests (no external services needed)
npm run test:local # local-mode accounts and isolation (needs the app running: BASE=http://localhost:3000)
```

Requires Node.js 20.9 or later.

### 4. Deploy (Vercel)

1. Import the repo, add the environment variables, deploy.
2. `vercel.json` schedules `/api/cron` every 10 minutes. Set `CRON_SECRET` in Vercel and it's sent automatically. (On the Hobby plan, Vercel limits cron frequency; use a paid plan or any external scheduler that calls `GET /api/cron` with `Authorization: Bearer $CRON_SECRET`.)
3. Update the Supabase Site URL and Redirect URLs to the production domain.

### 5. Optional integrations

**Connect your Google account (Gmail, Google Calendar, Google Drive)**

One Google sign-in gives Gogo access to all three. Each copy of Digital Gogo needs its own pair of Google sign-in keys, made once (about 10 minutes, free):

1. Go to https://console.cloud.google.com and sign in with your Google account. Create a project (top bar → **New project**, name it `Digital Gogo`).
2. **APIs & Services → Library**: search for and **Enable** each of **Gmail API**, **Google Calendar API** and **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (or **Google Auth Platform → Branding**): choose **External**, app name `Digital Gogo`, your email as support and developer contact. Under **Audience / Test users**, add your own Gmail address.
4. **Data access / Scopes**: add `openid`, `email`, `gmail.readonly`, `gmail.send`, `calendar.readonly` and `drive.readonly`.
5. **Credentials → Create credentials → OAuth client ID** → type **Web application**. Under **Authorised redirect URIs** add exactly: `http://localhost:3000/api/integrations/google/callback` (on a server, use `{NEXT_PUBLIC_APP_URL}/api/integrations/google/callback`). Click **Create** and copy the **Client ID** and **Client secret**.
6. Add them to `.env.local` and restart Digital Gogo:
   ```
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   ```
   In local mode nothing else is needed (tokens are encrypted with a key kept in `.data`). With Supabase, also set `TOKEN_ENCRYPTION_KEY`.
7. In Gogo: **Settings → Connected services → Google account → Connect**, or tap **Continue with Google** when Gogo asks. Google will say the app is unverified while it's in testing: choose **Continue**, tick the permissions, and you're connected.

While the app is in Google's "testing" mode, only the test users you added can connect, and Google may ask you to reconnect about once a week. Publishing the app for everyone requires Google's verification because Gmail and Drive access are sensitive.

**Microsoft Outlook (mail + calendar)**
1. Microsoft Entra ID → App registrations → New registration. Redirect URI (Web): `{NEXT_PUBLIC_APP_URL}/api/integrations/microsoft/callback`.
2. API permissions (Microsoft Graph, delegated): `offline_access`, `User.Read`, `Mail.Read`, `Mail.Send`, `Calendars.Read`.
3. Certificates & secrets → new client secret. Set `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, and `MICROSOFT_TENANT` (`common` for personal + work accounts).

**Live web research**: set `TAVILY_API_KEY` ([tavily.com](https://tavily.com)).

**Email notifications**: set `RESEND_API_KEY` and `EMAIL_FROM` ([resend.com](https://resend.com)), then users can turn on email notifications in Settings.

---

## Architecture

```
src/
  proxy.ts                      Session refresh + route protection (Next 16 "proxy", formerly middleware)
  app/
    (auth)/                     login, signup, forgot-password, reset-password
    auth/                       callback (PKCE/OAuth), confirm (token_hash), signout
    (app)/                      home, chat, chat/[id], projects, projects/[id], tasks, activity, settings
    api/
      agent/                    POST: streams the agent run as NDJSON events
      approvals/[id]/           POST approve|reject → executes + verifies
      integrations/[provider]/  connect, callback (OAuth); disconnect; status
      files/                    project file upload (Storage) + text extraction; signed download; delete
      calendar/  fx/  export/  account/  reminders/tick/  cron/
  lib/
    agent/provider.ts           Model-provider abstraction (Anthropic, OpenAI-compatible)
    agent/tools.ts              Tool registry (zod schemas, availability, timeouts)
    agent/prompt.ts             Context retrieval + system prompt
    agent/run.ts                The agent loop, run/step persistence, retries
    integrations/oauth.ts       OAuth (Google, Microsoft), encrypted tokens, refresh, revoke
    integrations/adapters.ts    Gmail / Outlook send + verify, email search, calendar events
    server/                     approvals, reminders, logging/notifications, FX, search, files, crypto
    dates.ts                    Time-zone-aware dates, recurrence, schedules
  components/
    app/                        store (data + realtime + streaming), Shell, modals
    chat/                       ChatView, Composer, Cards, SessionWindow
    views/                      Projects, Tasks, Activity, Settings
supabase/migrations/0001_init.sql
tests/                          rls.test.mjs (PGlite), agent.test.ts (mock model servers)
```

### Agent events (NDJSON from `/api/agent`)

`conv` (conversation id) → `step` (execution trace updates) → `text` (streamed deltas) → `ref` (task/approval/routine/project/connect cards) → `session` (session window) → `sources` (web results) → `done` | `error`.

### Data model

`profiles`, `user_preferences`, `memories`, `projects`, `project_files`, `conversations`, `messages`, `agent_runs`, `agent_run_steps`, `tasks`, `automations`, `approvals`, `activity_logs`, `notifications`, `connected_services`, plus server-only `service_tokens` and `oauth_states`.

### Security

- **Row Level Security on every user table**: users can only read and write their own rows. Triggers stop rows from pointing at another user's project or conversation. `tests/rls.test.mjs` checks this.
- **OAuth tokens** are encrypted (AES-256-GCM) in `service_tokens`, a table with RLS and no policies, so only the server's service role can read it. Users can see that a service is connected but can't read tokens or fake a connection.
- **Server-only secrets**: API keys and the service-role key are never sent to the browser (`server-only` imports enforce this).
- **Validated inputs** on every API route and tool (zod). The model can only call fixed tools; it can't run code or reach arbitrary URLs.
- **Approval-first**: consequential actions are drafted and wait for the user. A double-click can't send twice (the approval is claimed atomically before sending).
- **Verified outcomes**: an email is "Confirmed" only after Gogo finds it in the Sent folder; otherwise "Submitted" or "Failed".
- Private project files live in a private Storage bucket under the user's folder, downloaded via short-lived signed URLs.

### Adding a service adapter

1. Add the service to `src/lib/services.ts` (name, icon, permissions, scopes, provider).
2. If it uses OAuth, add the provider's endpoints in `lib/integrations/oauth.ts`.
3. Implement its operations in `lib/integrations/adapters.ts`, returning a verified status.
4. Wire execution into `lib/server/approvals.ts` (for actions that need approval) and/or add a tool in `lib/agent/tools.ts` with `available: (ctx) => ctx.connected.has("your_service")`.

### Changing the model

Set `AI_PROVIDER` and the matching keys. To add another provider, implement `ModelProvider` in `lib/agent/provider.ts`.
