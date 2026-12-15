import { generateText, Output } from "ai";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getModel, isModelUnavailable, modelCandidates } from "@/lib/ai";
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
        sample: z.array(z.record(z.string(), cell)).max(30),
      }),
    )
    .min(1)
    .max(30),
  previous: z
    .object({ sql: z.string().max(10000), error: z.string().max(2000) })
    .optional(),
  /** Likely links between tables (shared columns), to help questions that combine files. */
  links: z.array(z.string().max(500)).max(30).optional(),
  /** A saved report format to follow: same layout, adapted to the current data. */
  template: z
    .object({ title: z.string().max(200), sql: z.string().max(20000), notes: z.string().max(5000) })
    .optional(),
});

const answerSchema = z.object({
  kind: z
    .enum(["query", "text"])
    .describe('"query" when the answer needs numbers or rows from the data; "text" when it can be answered from the table descriptions alone (e.g. "what is this file about", "what columns are there").'),
  sql: z.string().describe('For "query": one DuckDB SELECT (or WITH ... SELECT) query that answers the question. For "text": an empty string.'),
  explanation: z
    .string()
    .describe('For "query": one or two plain-English sentences on what the result shows. For "text": the full answer in simple language (a short paragraph or bullet points).'),
  title: z.string().describe("A short report title, under 8 words."),
  chart: z.object({
    type: z.enum(["bar", "line", "pie", "none"]),
    x: z.string().nullable().describe("Result column for the X axis or pie labels."),
    y: z.array(z.string()).describe("Numeric result columns to plot."),
  }),
});

const SYSTEM = `You are an expert MIS analyst who writes DuckDB SQL for a non-technical manager.
The user has uploaded spreadsheets; each sheet is a table. Some sheets may be notes, data dictionaries or
question lists rather than data: use them to understand the data, and query the real data tables.
If the question is about the data itself (what it contains, what columns mean), answer with kind "text".
Otherwise answer with kind "query".
SQL rules:
- Write exactly one read-only query: SELECT or WITH ... SELECT. Never modify data.
- Only use the tables and columns given. Quote identifiers with double quotes if needed.
- Use readable column aliases in snake_case (e.g. total_sales, month).
- For "by month" use strftime(date_col, '%Y-%m') AS month and ORDER BY month.
- Round money and averages to 2 decimals. Sort results in a useful order.
- Add LIMIT 1000 unless the question needs every row.
- Text matching should be case-insensitive (ILIKE or lower()).
- Combining files: when the question needs data from more than one table (e.g. sales file + customer master,
  or one sheet per department/branch), combine them in the query.
  * Same kind of data in several tables: stack with UNION ALL BY NAME and add a column saying which table each row came from.
  * Lookup (like Excel VLOOKUP/XLOOKUP): LEFT JOIN the lookup table on the matching key so no main rows are lost.
    Compare keys as lower(trim(CAST(col AS VARCHAR))) on both sides, since IDs are often typed differently.
    If the lookup table may repeat a key, first keep one row per key (QUALIFY row_number() OVER (PARTITION BY key) = 1).
  * "Which X are missing from Y" / reconciliation: LEFT JOIN ... WHERE right key IS NULL, or FULL OUTER JOIN to compare both sides.
- Chart: "line" for trends over time, "bar" for comparing categories, "pie" only for shares of a whole with at most 8 slices, "none" for single values or detailed lists.`;

export async function POST(request: NextRequest) {
  if (!(await currentUserId())) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const { question, tables, previous, template, links } = parsed.data;

  const schemaText = tables
    .map(
      (t) =>
        `Table "${t.name}" (${t.rowCount} rows)\nColumns: ${t.columns
          .map((c) => `${c.name} ${c.type}`)
          .join(", ")}\nSample rows: ${JSON.stringify(t.sample)}`,
    )
    .join("\n\n");

  const linkText = links?.length ? `\n\nHow the tables seem to connect:\n- ${links.join("\n- ")}` : "";
  let prompt = `Today is ${new Date().toISOString().slice(0, 10)}.\n\n${schemaText}${linkText}\n\nQuestion: ${question}`;
  if (template) {
    prompt += `\n\nThis is a saved report format called "${template.title}". Produce the same report layout (same kind of columns, grouping, sorting and chart) on the data above. Table and column names may differ from the format: map them to the closest matching ones.${template.sql ? `\nThe format's SQL was: ${template.sql}` : ""}${template.notes ? `\nThe format's notes: ${template.notes}` : ""}`;
  }
  if (previous) {
    prompt += `\n\nYour previous SQL failed. Fix it.\nSQL: ${previous.sql}\nError: ${previous.error}`;
  }

  let lastError: unknown = null;
  for (const modelName of modelCandidates()) {
    try {
      const { output } = await generateText({
        model: getModel(modelName),
        system: SYSTEM,
        prompt,
        output: Output.object({ schema: answerSchema }),
      });
      return NextResponse.json({ ...output, sql: output.kind === "text" ? "" : output.sql });
    } catch (err) {
      lastError = err;
      if (isModelUnavailable(err)) {
        console.warn(`model ${modelName} unavailable, trying next`, (err as Error).message);
        continue;
      }
      break;
    }
  }

  console.error("ask failed", lastError);
  return NextResponse.json(explainError(lastError), { status: 502 });
}

/** Turns an AI error into a plain-English message that says what actually went wrong. */
function explainError(err: unknown): { error: string } {
  const e = err as { message?: string; statusCode?: number };
  const message = e?.message ?? String(err);
  if (message === "MISSING_AI_KEY") {
    return { error: "The AI key is not set up. Add GOOGLE_GENERATIVE_AI_API_KEY in Vercel → Settings → Environment Variables, then redeploy." };
  }
  if (e?.statusCode === 400 && /api key/i.test(message)) {
    return { error: "The Gemini API key was rejected. Check GOOGLE_GENERATIVE_AI_API_KEY in Vercel and redeploy." };
  }
  if (e?.statusCode === 403) {
    return { error: "Google refused the request (permission denied). Check that the Gemini API key is valid and enabled." };
  }
  if (e?.statusCode === 429 || /quota|rate limit|exhausted/i.test(message)) {
    return { error: "The free Gemini limit was reached for now. Wait a minute and try again." };
  }
  if (isModelUnavailable(err)) {
    return { error: "None of the Gemini models are available to this key right now. Set GEMINI_MODEL in Vercel to a current model name." };
  }
  if (/schema|parse|no object generated|json/i.test(message)) {
    return { error: "The AI gave an unclear answer. Please try asking again, a bit more specifically." };
  }
  return { error: `The AI service returned an error: ${message.slice(0, 200)}` };
}
