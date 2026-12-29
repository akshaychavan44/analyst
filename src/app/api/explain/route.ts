import { NextResponse, type NextRequest } from "next/server";
import { explainError } from "@/lib/ask-core";
import { explainRequestSchema, explainResult } from "@/lib/explain-core";
import { currentUserId } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!(await currentUserId())) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const parsed = explainRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    return NextResponse.json({ summary: await explainResult(parsed.data) });
  } catch (err) {
    console.error("explain failed", err);
    return NextResponse.json(explainError(err), { status: 502 });
  }
}
