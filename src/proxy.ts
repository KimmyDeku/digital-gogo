import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { LOCAL_MODE, SESSION_COOKIE } from "@/lib/local/mode";

const PUBLIC = ["/login", "/signup", "/forgot-password", "/auth", "/api/cron", "/api/local/auth", "/api/local/file", "/api/integrations/google/callback", "/api/integrations/microsoft/callback"];

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p + "/"));
  // Demo mode (set by "Skip sign in"): pages work without an account; API routes still need a real session.
  if (request.cookies.get("gogo-demo")?.value === "1" && !path.startsWith("/api/")) return NextResponse.next({ request });
  let response = NextResponse.next({ request });
  let signedIn: boolean;

  if (LOCAL_MODE) {
    // Local mode: the cookie is verified (signature, expiry, account) by the pages and API routes themselves.
    signedIn = !!request.cookies.get(SESSION_COOKIE)?.value;
  } else {
    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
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
    signedIn = !!user;
  }

  if (!signedIn && !isPublic) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const to = new URL("/login", request.url);
    if (path !== "/" && path !== "/home") to.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(to);
  }
  if (LOCAL_MODE && path === "/login" && request.nextUrl.searchParams.has("expired")) {
    response.cookies.delete(SESSION_COOKIE); // stale session (e.g. local data was reset)
    return response;
  }
  if (signedIn && (path === "/login" || path === "/signup")) return NextResponse.redirect(new URL("/home", request.url));
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
