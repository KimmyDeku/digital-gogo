import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/signup", "/forgot-password", "/auth", "/api/cron", "/api/integrations/google/callback", "/api/integrations/microsoft/callback"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  // Demo mode (set by "Skip sign in"): pages work without Supabase; API routes still need a real session.
  if (request.cookies.get("gogo-demo")?.value === "1" && !request.nextUrl.pathname.startsWith("/api/") && request.nextUrl.pathname !== "/setup") return response;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    if (request.nextUrl.pathname !== "/setup") return NextResponse.redirect(new URL("/setup", request.url));
    return response;
  }
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // Refreshes the session cookie when needed. Do not remove.
  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p + "/")) || path === "/setup";

  if (!user && !isPublic) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const to = new URL("/login", request.url);
    if (path !== "/") to.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(to);
  }
  if (user && (path === "/login" || path === "/signup")) return NextResponse.redirect(new URL("/home", request.url));
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
