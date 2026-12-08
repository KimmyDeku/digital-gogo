import { Suspense } from "react";
import { ForgotForm } from "@/components/auth/AuthForms";

export const metadata = { title: "Forgot Password · Digital Gogo" };

export default function Page() {
  return <Suspense><ForgotForm /></Suspense>;
}
