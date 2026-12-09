import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { DEMO_COOKIE, DEMO_EMAIL, DEMO_USER_ID, demoPrefs, demoProfile } from "@/lib/demo";
import { getUser } from "@/lib/supabase/server";
import { GogoProvider } from "@/components/app/store";
import { LOCAL_MODE } from "@/lib/local/mode";
import { Shell } from "@/components/app/Shell";
import type { Prefs, Profile } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if ((await cookies()).get(DEMO_COOKIE)?.value === "1") {
    return (
      <GogoProvider demo userId={DEMO_USER_ID} email={DEMO_EMAIL} initialProfile={demoProfile()} initialPrefs={demoPrefs()}>
        <Shell>{children}</Shell>
      </GogoProvider>
    );
  }
  const { supabase, user } = await getUser();
  if (!user) redirect(LOCAL_MODE ? "/login?expired=1" : "/login");
  let [{ data: profile }, { data: prefs }] = await Promise.all([
    supabase.from("profiles").select("id,full_name,avatar_url").eq("id", user.id).maybeSingle(),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
  ]);
  // Accounts created before the migration ran have no rows yet: create them.
  if (!profile) ({ data: profile } = await supabase.from("profiles").upsert({ id: user.id, full_name: (user.user_metadata?.full_name as string) || "" }).select("id,full_name,avatar_url").single());
  if (!prefs) ({ data: prefs } = await supabase.from("user_preferences").upsert({ user_id: user.id }).select("*").single());
  if (!profile || !prefs) throw new Error("Your profile couldn't be loaded. Check that the database migration has been run.");
  return (
    <GogoProvider userId={user.id} email={user.email || ""} initialProfile={profile as Profile} initialPrefs={prefs as Prefs}>
      <Shell>{children}</Shell>
    </GogoProvider>
  );
}
