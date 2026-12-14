import "server-only";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/supabase/server";
import { EMAIL_SETUP_MESSAGE } from "./email";

export type User = { id: string; email: string | null };

/** Wraps an API handler: requires sign-in and turns errors into friendly messages. */
export function withUser<A extends unknown[]>(handler: (user: User, ...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    try {
      return await handler(user, ...args);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown): Response {
  const message = e instanceof Error ? e.message : String(e);
  console.error("api error", e);
  if (message === "EMAIL_NOT_SET_UP") return NextResponse.json({ error: EMAIL_SETUP_MESSAGE }, { status: 400 });
  if (message === "MISSING_DATABASE_URL" || message === "MISSING_SUPABASE_SECRET") {
    return NextResponse.json({ error: "The database is not connected yet (missing Supabase settings in Vercel)." }, { status: 500 });
  }
  if (/Invalid login|535|BadCredentials|Username and Password not accepted/i.test(message)) {
    return NextResponse.json({ error: "Gmail refused the login. Check GMAIL_USER and GMAIL_APP_PASSWORD in Vercel." }, { status: 400 });
  }
  return NextResponse.json({ error: message }, { status: 400 });
}

export const notFound = () => NextResponse.json({ error: "Report not found." }, { status: 404 });
