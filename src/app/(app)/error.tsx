"use client";
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="view"><div className="empty"><div className="frieze" /><h3>Something went wrong</h3>
      <p>{error.message || "This page couldn’t load."}</p><button className="btn primary" onClick={reset}>Try again</button></div></div>
  );
}
