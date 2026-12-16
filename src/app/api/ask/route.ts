import { NextResponse, type NextRequest } from "next/server";
import { askAi, askRequestSchema, explainError } from "@/lib/ask-core";
import { currentUserId } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!(await currentUserId())) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const parsed = askRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    return NextResponse.json(await askAi(parsed.data));
  } catch (err) {
    console.error("ask failed", err);
    return NextResponse.json(explainError(err), { status: 502 });
  }
}
