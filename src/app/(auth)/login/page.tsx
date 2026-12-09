import { Suspense } from "react";
import { env } from "@/lib/env";
import { LoginForm } from "@/components/auth/AuthForms";

export const metadata = { title: "Sign in · Digital Gogo" };

export default function Page() {
  return <Suspense><LoginForm demo={env.demoEnabled()} /></Suspense>;
}
