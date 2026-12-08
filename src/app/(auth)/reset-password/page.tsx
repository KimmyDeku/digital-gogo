import { Suspense } from "react";
import { ResetForm } from "@/components/auth/AuthForms";

export const metadata = { title: "Reset Password · Digital Gogo" };

export default function Page() {
  return <Suspense><ResetForm /></Suspense>;
}
