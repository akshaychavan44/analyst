import { generateText, Output } from "ai";
import { z } from "zod";
import { isModelUnavailable, withAvailableModel } from "@/lib/ai";

/**
 * The AI part of "Ask a question": the rules for writing SQL, the answer shape and the call to
 * Gemini. Shared by the /api/ask route and the answer test set (scripts/test-answers.ts).
 */

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const askRequestSchema = z.object({
  question: z.string().min(1).max(2000),
  tables: z
    .array(
      z.object({
        name: z.string().max(200),
        rowCount: z.number(),
        columns: z.array(z.object({ name: z.string().max(200), type: z.string().max(100) })).max(300),
        sample: z.array(z.record(z.string(), cell)).max(30),
        /** Set for a table kept from an earlier answer ("Keep as table"): the answer's title. */
        keptFrom: z.string().max(300).optional(),
      }),
    )
    .min(1)
    .max(30),
  previous: z
    .object({ sql: z.string().max(10000), error: z.string().max(2000) })
    .optional(),
  /** The last few questions and their SQL, oldest first, so follow-ups like "give me a pie chart" make sense. */
  history: z
    .array(
      z.object({
        question: z.string().max(2000),
        sql: z.string().max(10000),
        rowCount: z.number(),
        columns: z.array(z.string().max(200)).max(50),
      }),
    )
    .max(3)
    .optional(),
  /** Tables earlier answers used that aren't loaded now, so the AI says so instead of querying them. */
  missing: z.array(z.string().max(200)).max(30).optional(),
  /** Likely links between tables (shared columns), to help questions that combine files. */
  links: z.array(z.string().max(500)).max(30).optional(),
  /** A saved report format to follow: same layout, adapted to the current data. */
  template: z
    .object({ title: z.string().max(200), sql: z.string().max(20000), notes: z.string().max(5000) })
    .optional(),
});


export type AskRequest = z.infer<typeof askRequestSchema>;

/** How the app re-counts one number from the raw table to check the AI's answer (see answer-check.ts). */
export const numberCheckSchema = z.object({
  result_column: z.string().describe("Result column to check. Empty for measure \"rows\"."),
  table: z.string().describe("The one raw table to re-count from."),
  measure: z.enum(["sum", "count", "count_distinct", "avg", "min", "max", "rows"]),
  source_column: z.string().describe('Raw column to add up / average / count distinct. Empty for "count" and "rows".'),
  filter: z.string().describe('WHERE condition on the raw table, or "".'),
  group_by: z.string().describe('Expression on the raw table giving each result row\'s label, or "".'),
  result_group_column: z.string().describe('Result column holding that label, or "".'),
});

export type NumberCheck = z.infer<typeof numberCheckSchema>;

export const answerSchema = z.object({
  kind: z
    .enum(["query", "text"])
    .describe('"query" when the answer needs numbers or rows from the data; "text" when it can be answered from the table descriptions alone (e.g. "what is this file about", "what columns are there").'),
  sql: z.string().describe('For "query": one DuckDB SELECT (or WITH ... SELECT) query that answers the question. For "text": an empty string.'),
  explanation: z
    .string()
    .describe('For "query": one or two plain-English sentences on what the numbers show; never mention the chart or its type. For "text": the full answer in simple language (a short paragraph or bullet points).'),
  title: z.string().describe("A short report title, under 8 words."),
  chart: z.object({
    type: z.enum(["bar", "line", "pie", "none"]),
    x: z.string().nullable().describe("Result column for the X axis or pie labels."),
    y: z.array(z.string()).describe("Numeric result columns to plot."),
  }),
  checks: z
    .array(numberCheckSchema)
    .max(3)
    .describe('For "query": 1 to 3 number checks (see the system rules). For "text": an empty list.'),
});

export const SYSTEM = `You are an expert MIS analyst who writes DuckDB SQL for a non-technical manager.
The user has uploaded spreadsheets; each sheet is a table. Some sheets may be notes, data dictionaries or
question lists rather than data: use them to understand the data, and query the real data tables.
If the question is about the data itself (what it contains, what columns mean), answer with kind "text".
Otherwise answer with kind "query".
SQL rules:
- Write exactly one read-only query: SELECT or WITH ... SELECT. Never modify data.
- Only use the tables and columns given. Quote identifiers with double quotes if needed.
- Use readable column aliases in snake_case (e.g. total_sales, month).
- Split the numbers only when the question asks for it ("by", "per", "each", "-wise", "monthly", a list, a comparison, a chart).
  "Total sales from January to March" or "how many orders in Q1" is ONE row with one number over the whole period, never one row per month.
- "The difference between A and B" or "how much more" is ONE row: both numbers and the difference in its own column.
- Never add a filter the question doesn't ask for. Total sales means every row: don't keep only delivered orders, or leave out
  cancelled, returned or pending ones, on your own. If it matters, mention it in the explanation instead.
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
- Chart: "line" for trends over time, "bar" for comparing categories, "pie" only for shares of a whole with at most 8 slices, "none" for single values or detailed lists.
  * If the user asks for a chart, always return at least 2 rows, one per slice/bar/point. If they name the type, use that type (a pie may then have up to 12 slices).
  * A single number or a single top row cannot be charted: chart the breakdown it comes from instead (e.g. top month -> total sales for every month).
- Tables marked "kept from an earlier answer" are small summaries. When they have too few rows for the question, query the detailed data table instead.
Follow-up questions: earlier questions may be listed with their SQL. Use them only when the new question depends on them
(e.g. "give me pie chart", "now only for West", "same by month"): keep the same numbers and filters and change only what is asked.
When the new question stands on its own, ignore them.
Language: the question may be in Hindi, Hinglish or another Indian language, and may come from speech, so words can be
misspelt. Work out what is meant. Names and values said in Hindi are usually written in English in the data (e.g. "मुंबई" is 'Mumbai',
"वेस्ट" is 'West'): use the spelling in the sample rows. Write the explanation in the question's own language and script.
The title and the column aliases are always in English.
Number checks: the app re-counts the key numbers straight from ONE raw table, without your SQL, and compares.
For each check say which result column to compare and how to compute it from a single raw table:
- measure: sum / avg / min / max of source_column, count (rows) or count_distinct of source_column, or "rows"
  for list answers (the number of result rows must equal the number of matching raw rows).
- filter: the WHERE condition on that raw table that matches the question (e.g. lower("region") = 'west'), or "" for none.
- group_by: for grouped answers, the expression on the raw table that gives each result row's label
  (e.g. "region" or strftime("order_date", '%Y-%m')), and result_group_column = the result column holding that label.
  Use "" for both when the result is one row or a list.
Pick the most important number (e.g. the total or count the question asks for). Use only real columns of that table.`;

export type AiAnswer = z.infer<typeof answerSchema>;

export function buildPrompt({ question, tables, previous, template, links, history, missing }: AskRequest): string {
  const schemaText = tables
    .map(
      (t) =>
        `Table "${t.name}" (${t.rowCount} rows${t.keptFrom ? `, kept from an earlier answer: ${t.keptFrom}` : ""})\nColumns: ${t.columns
          .map((c) => `${c.name} ${c.type}`)
          .join(", ")}\nSample rows: ${JSON.stringify(t.sample)}`,
    )
    .join("\n\n");

  const linkText = links?.length ? `\n\nHow the tables seem to connect:\n- ${links.join("\n- ")}` : "";
  const historyText = history?.length
    ? `\n\nEarlier questions, oldest first:\n${history
        .map((h) => `- "${h.question}" -> ${h.rowCount} row${h.rowCount === 1 ? "" : "s"} (${h.columns.join(", ")})\n  SQL: ${h.sql}`)
        .join("\n")}`
    : "";
  const missingText = missing?.length
    ? `\n\nNot loaded any more: ${missing.join(", ")}. Never query these, even though earlier SQL did. If the question needs rows that only they had, answer with kind "text": name the missing table and ask the user to add that file again.`
    : "";
  let prompt = `Today is ${new Date().toISOString().slice(0, 10)}.\n\n${schemaText}${linkText}${historyText}${missingText}\n\nQuestion: ${question}`;
  if (template) {
    prompt += `\n\nThis is a saved report format called "${template.title}". Produce the same report layout (same kind of columns, grouping, sorting and chart) on the data above. Table and column names may differ from the format: map them to the closest matching ones.${template.sql ? `\nThe format's SQL was: ${template.sql}` : ""}${template.notes ? `\nThe format's notes: ${template.notes}` : ""}`;
  }
  if (previous) {
    prompt += `\n\nYour previous SQL failed. Fix it.\nSQL: ${previous.sql}\nError: ${previous.error}`;
  }

  return prompt;
}

/** Asks Gemini (trying each available model) and returns its answer, or throws the last error. */
export async function askAi(input: AskRequest): Promise<AiAnswer> {
  const prompt = buildPrompt(input);
  const { output } = await withAvailableModel((model) =>
    generateText({ model, system: SYSTEM, prompt, output: Output.object({ schema: answerSchema }) }),
  );
  return { ...output, sql: output.kind === "text" ? "" : output.sql, checks: output.kind === "text" ? [] : output.checks };
}

/** Turns an AI error into a plain-English message that says what actually went wrong. */
export function explainError(err: unknown): { error: string; limit?: boolean } {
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
    return { error: "The free Gemini limit was reached for now. Wait a minute and try again.", limit: true };
  }
  if (isModelUnavailable(err)) {
    return { error: "None of the Gemini models are available to this key right now. Set GEMINI_MODEL in Vercel to a current model name." };
  }
  if (/schema|parse|no object generated|json/i.test(message)) {
    return { error: "The AI gave an unclear answer. Please try asking again, a bit more specifically." };
  }
  return { error: `The AI service returned an error: ${message.slice(0, 200)}` };
}
