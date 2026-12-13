import { generateText, Output } from "ai";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getModel } from "@/lib/ai";
import { currentUserId } from "@/lib/supabase/server";

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const requestSchema = z.object({
  question: z.string().min(1).max(2000),
  tables: z
    .array(
      z.object({
        name: z.string().max(200),
        rowCount: z.number(),
        columns: z.array(z.object({ name: z.string().max(200), type: z.string().max(100) })).max(300),
        sample: z.array(z.record(z.string(), cell)).max(5),
      }),
    )
    .min(1)
    .max(30),
  previous: z
    .object({ sql: z.string().max(10000), error: z.string().max(2000) })
    .optional(),
});

const answerSchema = z.object({
  sql: z.string().describe("One DuckDB SELECT (or WITH ... SELECT) query that answers the question."),
  explanation: z.string().describe("One or two plain-English sentences on what the result shows, for a non-technical manager."),
  title: z.string().describe("A short report title, under 8 words."),
  chart: z.object({
    type: z.enum(["bar", "line", "pie", "none"]),
    x: z.string().nullable().describe("Result column for the X axis or pie labels."),
    y: z.array(z.string()).describe("Numeric result columns to plot."),
  }),
});

const SYSTEM = `You are an expert MIS analyst who writes DuckDB SQL.
Rules:
- Write exactly one read-only query: SELECT or WITH ... SELECT. Never modify data.
- Only use the tables and columns given. Quote identifiers with double quotes if needed.
- Use readable column aliases in snake_case (e.g. total_sales, month).
- For "by month" use strftime(date_col, '%Y-%m') AS month and ORDER BY month.
- Round money and averages to 2 decimals. Sort results in a useful order.
- Add LIMIT 1000 unless the question needs every row.
- Text matching should be case-insensitive (ILIKE or lower()).
- Chart: "line" for trends over time, "bar" for comparing categories, "pie" only for shares of a whole with at most 8 slices, "none" for single values or detailed lists.`;

export async function POST(request: NextRequest) {
  if (!(await currentUserId())) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const { question, tables, previous } = parsed.data;

  const schemaText = tables
    .map(
      (t) =>
        `Table "${t.name}" (${t.rowCount} rows)\nColumns: ${t.columns
          .map((c) => `${c.name} ${c.type}`)
          .join(", ")}\nSample rows: ${JSON.stringify(t.sample)}`,
    )
    .join("\n\n");

  let prompt = `Today is ${new Date().toISOString().slice(0, 10)}.\n\n${schemaText}\n\nQuestion: ${question}`;
  if (previous) {
    prompt += `\n\nYour previous SQL failed. Fix it.\nSQL: ${previous.sql}\nError: ${previous.error}`;
  }

  try {
    const { output } = await generateText({
      model: getModel(),
      system: SYSTEM,
      prompt,
      output: Output.object({ schema: answerSchema }),
    });
    return NextResponse.json(output);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "MISSING_AI_KEY") {
      return NextResponse.json(
        { error: "The AI key is not set up yet. Add GOOGLE_GENERATIVE_AI_API_KEY (see README)." },
        { status: 500 },
      );
    }
    if (/quota|rate|429|exhausted/i.test(message)) {
      return NextResponse.json(
        { error: "The free AI limit was reached for now. Wait a minute and try again." },
        { status: 429 },
      );
    }
    console.error("ask failed", err);
    return NextResponse.json({ error: "The AI could not answer that. Try rephrasing the question." }, { status: 500 });
  }
}
