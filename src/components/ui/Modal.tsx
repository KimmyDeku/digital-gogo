"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useGogo } from "@/components/app/store";

/** Accessible dialog with a form. onSubmit may return false to keep it open. */
export function Modal({ title, children, submit, danger, onSubmit, dismissable = true, footer }: {
  title: ReactNode; children: ReactNode; submit?: string; danger?: boolean; dismissable?: boolean; footer?: ReactNode;
  onSubmit?: (fd: FormData) => Promise<boolean | void> | boolean | void;
}) {
  const { closeModal } = useGogo(); const [busy, setBusy] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>("input,textarea,select,button.btn.primary"); first?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && dismissable) closeModal(); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [closeModal, dismissable]);
  const handle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!onSubmit) { closeModal(); return; }
    setBusy(true); const ok = await onSubmit(new FormData(e.currentTarget)); setBusy(false);
    if (ok !== false) closeModal();
  };
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && dismissable) closeModal(); }}>
      <div className="modal" role="dialog" aria-modal="true" ref={ref}>
        <form onSubmit={handle}>
          {typeof title === "string" ? <h2>{title}</h2> : title}
          {children}
          {footer ?? (
            <div className="acts">
              {dismissable && <button type="button" className="btn ghost" onClick={closeModal}>Cancel</button>}
              {submit && <button className={`btn ${danger ? "danger" : "primary"}`} disabled={busy}>{busy ? "Working…" : submit}</button>}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

export function useConfirm() {
  const { openModal } = useGogo();
  return (title: string, body: string, label: string, fn: () => Promise<unknown> | unknown) =>
    openModal(<Modal title={title} submit={label} danger onSubmit={async () => { await fn(); }}><p className="muted">{body}</p></Modal>);
}
