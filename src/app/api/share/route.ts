import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { getShare, saveShare, stopShare } from "@/lib/server/share";

const schema = z.object({ title: z.string().trim().max(100), reports: z.array(z.string().uuid()).min(1).max(200) });

/** The owner's side of the view-only link: see it, switch it on or change it, switch it off. */
export const GET = withUser(async (user) => NextResponse.json({ link: await getShare(user.id) }));

export const PUT = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pick at least one report to share." }, { status: 400 });
  return NextResponse.json({ link: await saveShare(user.id, parsed.data.title, parsed.data.reports) });
});

export const DELETE = withUser(async (user) => {
  await stopShare(user.id);
  return NextResponse.json({ ok: true });
});
