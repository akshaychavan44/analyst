import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { viewShare } from "@/lib/server/share";

const schema = z.object({ token: z.string().max(100), first: z.boolean() });
const headers = { "cache-control": "no-store", "x-robots-tag": "noindex" };

/** Open to anyone: a shared dashboard, for whoever has its link. The token is in the body, so it stays out of API logs. */
export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  try {
    const shared = parsed.success ? await viewShare(parsed.data.token, parsed.data.first) : null;
    return shared ? NextResponse.json(shared, { headers }) : NextResponse.json({ off: true }, { status: 404, headers });
  } catch (e) {
    console.error("share view", e); // no details for visitors
    return NextResponse.json({ error: "The dashboard could not be loaded." }, { status: 500, headers });
  }
}
