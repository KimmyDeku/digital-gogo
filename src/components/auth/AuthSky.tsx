"use client";
import { useEffect, useState } from "react";

/** Sign-in page wallpaper that follows the device's time of day. */
export function AuthSky() {
  const [kind, setKind] = useState("day");
  useEffect(() => { const f = () => { const h = new Date().getHours(); setKind(h >= 5 && h < 12 ? "day" : h >= 12 && h < 18 ? "dusk" : "night"); }; f(); const i = setInterval(f, 60_000); return () => clearInterval(i); }, []);
  return <div className="auth-sky" data-sky={kind} aria-hidden="true" />;
}
