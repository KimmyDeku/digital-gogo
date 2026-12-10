import Link from "next/link";
export default function NotFound() {
  return (
    <div className="auth-page"><div className="auth-sky" aria-hidden="true" />
      <main className="auth-card"><h1>Page not found</h1><p className="muted">That page doesn’t exist.</p><Link className="btn primary wide" href="/chat">Go to chat</Link></main></div>
  );
}
