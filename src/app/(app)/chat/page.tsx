import { Suspense } from "react";
import { ChatView } from "@/components/chat/ChatView";
export const metadata = { title: "Chat · Digital Gogo" };
export default function Page() { return <Suspense><ChatView convId={null} /></Suspense>; }
