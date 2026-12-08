import { Suspense } from "react";
import { LoginForm } from "@/components/auth/AuthForms";

export const metadata = { title: "Sign in · Digital Gogo" };

export default function Page() {
  return <Suspense><LoginForm /></Suspense>;
}
