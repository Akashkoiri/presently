import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/auth/callback", "/offline"];
const DEMO_SESSION_COOKIE = "presently_demo_member";
const ALLOWED_DEMO_IDS = new Set(["emp-akash", "emp-meera"]);

function isDemoAllowed(): boolean {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.ALLOW_DEMO_LOGIN === "true"
  );
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const demoCookieValue = request.cookies.get(DEMO_SESSION_COOKIE)?.value;
  const hasDemoCookie =
    isDemoAllowed() &&
    Boolean(demoCookieValue && ALLOWED_DEMO_IDS.has(demoCookieValue));

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refreshes the auth token when expired; API routes perform authoritative DB role checks.
  const { data } = await supabase.auth.getClaims();
  const isAuthenticated = hasDemoCookie || Boolean(data?.claims?.sub);
  const { pathname } = request.nextUrl;

  const isApiRoute = pathname.startsWith("/api/");
  const isKioskDisplay =
    pathname.startsWith("/kiosk/") &&
    !pathname.startsWith("/kiosk/scan") &&
    Boolean(request.nextUrl.searchParams.get("key"));
  const isPublicAsset =
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/favicon.ico";
  const isPublicPath =
    isKioskDisplay ||
    isPublicAsset ||
    PUBLIC_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    );

  if (!isApiRoute && !isPublicPath && !isAuthenticated) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (pathname === "/login" && isAuthenticated) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl);
  }

  return supabaseResponse;
}
