import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAdmin } from "@/lib/server/access";
import { withUser } from "@/lib/server/api";
import { authBypass } from "@/lib/supabase/config";

/** The accuracy test uses about 100 of the day's free Gemini requests, which everyone shares: admin only. */
const allowed = (email: string | null) => authBypass || isAdmin(email);
const denied = () => NextResponse.json({ error: "Only the admin can use this page." }, { status: 403 });

export const GET = withUser(async (user) => (allowed(user.email) ? NextResponse.json({ ok: true }) : denied()));

const schema = z.object({
  right: z.number(),
  total: z.number(),
  wrong: z.array(z.object({ id: z.number(), label: z.string().max(20), mistake: z.string().max(400), sql: z.string().max(1500) })).max(100),
});

/** Writes the wrong answers to the server log, where they can be looked at to improve the app. Demo data only. */
export const POST = withUser(async (user, request: NextRequest) => {
  if (!allowed(user.email)) return denied();
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  console.log(`[accuracy] ${body.data.right} of ${body.data.total} right`);
  for (const w of body.data.wrong) console.log(`[accuracy] wrong ${JSON.stringify(w)}`);
  return NextResponse.json({ ok: true });
});
