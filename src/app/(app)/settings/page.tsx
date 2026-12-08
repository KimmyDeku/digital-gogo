import { Suspense } from "react";
import { SettingsView } from "@/components/views/SettingsView";
export const metadata = { title: "Settings · Digital Gogo" };
export default function Page() { return <Suspense><SettingsView /></Suspense>; }
