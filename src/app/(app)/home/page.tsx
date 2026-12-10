import { redirect } from "next/navigation";
// The old Home page: Gogo now opens straight onto the chat.
export default function Page() { redirect("/chat"); }
