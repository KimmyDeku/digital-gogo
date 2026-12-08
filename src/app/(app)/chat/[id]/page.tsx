import { Suspense } from "react";
import { ChatView } from "@/components/chat/ChatView";
export const metadata = { title: "Chat · Digital Gogo" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense><ChatView key={id} convId={id} /></Suspense>;
}
