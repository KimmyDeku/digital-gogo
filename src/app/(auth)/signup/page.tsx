import { Suspense } from "react";
import { SignupForm } from "@/components/auth/AuthForms";

export const metadata = { title: "Create account · Digital Gogo" };

export default function Page() {
  return <Suspense><SignupForm /></Suspense>;
}
