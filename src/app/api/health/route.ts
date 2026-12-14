import { NextResponse } from "next/server";
import { DuckDBInstance } from "@duckdb/node-api";
import { ensureSchema } from "@/lib/server/db";
import { emailConfigured } from "@/lib/server/email";

/** Quick self-check: is the database reachable and does the report engine start? Shows no data. */
export async function GET() {
  const check = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      return "ok";
    } catch (e) {
      console.error("health", e);
      return "failed";
    }
  };
  const database = await check(ensureSchema);
  const engine = await check(async () => {
    const db = await DuckDBInstance.create(":memory:");
    const c = await db.connect();
    await c.run("select 42");
    c.closeSync();
    db.closeSync();
  });
  return NextResponse.json({
    database,
    engine,
    email: emailConfigured() ? "set up" : "not set up",
    schedule: process.env.CRON_SECRET ? "set up" : "not set up",
  });
}
