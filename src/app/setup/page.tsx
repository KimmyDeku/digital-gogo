export const metadata = { title: "Setup · Digital Gogo" };

/** Shown when the server has no Supabase configuration yet. */
export default function Setup() {
  return (
    <div className="auth-page"><div className="auth-sky" aria-hidden="true" />
      <main className="auth-card">
        <h1>Finish setting up Digital Gogo</h1>
        <p className="muted">The server doesn’t have its Supabase settings yet.</p>
        <ol className="setup-steps">
          <li>Create a Supabase project and run <code>supabase/migrations/0001_init.sql</code>.</li>
          <li>Copy <code>.env.example</code> to <code>.env.local</code> and fill in <code>NEXT_PUBLIC_SUPABASE_URL</code>, <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, <code>SUPABASE_SERVICE_ROLE_KEY</code> and <code>ANTHROPIC_API_KEY</code>.</li>
          <li>Restart the server. Full steps are in <code>README.md</code>.</li>
        </ol>
      </main>
    </div>
  );
}
