import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authBypass, supabaseConfigured, supabaseKey, supabaseUrl } from "@/lib/supabase/config";
import { ACCESS_COOKIE, ACCESS_COOKIE_SECONDS, accessCookieValid, accessCookieValue, accessStatus } from "@/lib/server/access";

const PROTECTED = ["/workspace", "/dashboard", "/team", "/records", "/settings", "/accuracy"];
// API calls that work without an approved account (health check, the daily job, the approve/reject links, a shared dashboard).
const OPEN_API = ["/api/health", "/api/cron", "/api/access/decide", "/api/share/view"];

export async function proxy(request: NextRequest) {
  const isProtected = PROTECTED.some((p) => request.nextUrl.pathname.startsWith(p));

  if (authBypass) return NextResponse.next();
  if (!supabaseConfigured) {
    if (!isProtected) return NextResponse.next();
    return NextResponse.redirect(new URL("/login?error=not-configured", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // Refreshes the session cookie if needed and verifies the user.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (isProtected && !signedIn) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  // New accounts are on hold until the admin approves them.
  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/") && !OPEN_API.some((p) => path.startsWith(p));
  if (signedIn && (isProtected || isApi)) {
    const userId = String(data!.claims.sub);
    if (!accessCookieValid(userId, request.cookies.get(ACCESS_COOKIE)?.value)) {
      let status: string;
      try {
        status = await accessStatus({ id: userId, email: (data!.claims.email as string | undefined) ?? null }, request.nextUrl.origin);
      } catch (e) {
        console.error("access check", e);
        status = "error";
      }
      if (status !== "approved") {
        if (isApi) return NextResponse.json({ error: "Your account is waiting for approval." }, { status: 403 });
        return NextResponse.redirect(new URL(`/pending?s=${status}`, request.url));
      }
      response.cookies.set(ACCESS_COOKIE, accessCookieValue(userId), {
        httpOnly: true,
        sameSite: "lax",
        secure: request.nextUrl.protocol === "https:",
        path: "/",
        maxAge: ACCESS_COOKIE_SECONDS,
      });
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
