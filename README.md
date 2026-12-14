# Analyst

Your AI MIS analyst. Upload Excel or link a Google Sheet, let it clean the data, ask a question in plain
English, and get a table, a chart, the SQL it used, and an Excel download.

Everything runs on free plans with no credit card: Vercel Hobby, Supabase Free, Google Gemini free tier.

## How it works

- **Your data stays in your browser.** Files are read and queried on your own computer with DuckDB.
  Only column names and 3 sample rows per table go to the AI so it can write the SQL.
- **Auto-clean** on every upload: trims text, blanks out `NA`/`-`, fixes numbers like `₹1,20,000` and `(500)`,
  turns `DD/MM/YYYY` into real dates, drops empty rows/columns and exact duplicate rows, and tidies column names.
- **Ask → SQL → table + chart.** If the AI's SQL fails, it automatically gets one chance to fix it.
  You can also edit the SQL and run it yourself. Only read-only `SELECT` queries are allowed.

## Phase 1 (this version)

Google sign-in · Excel/CSV upload (each Excel sheet becomes a table) · Google Sheet link · auto-clean + preview ·
plain-English questions · table, chart and SQL · download as Excel.

## Phase 2 (next)

Saved reports (Supabase database) · scheduled email reports · dashboard · simple alerts.

## Setup (all free)

1. **Gemini key:** go to https://aistudio.google.com/apikey and create a key.
2. **Supabase project:** done. Its URL and publishable key are built into `src/lib/supabase/config.ts`.
3. **Google sign-in:** in Google Cloud Console create an OAuth client (Web application) and add
   `https://<your-project>.supabase.co/auth/v1/callback` as an authorized redirect URI. Paste its client ID and
   secret in Supabase → *Authentication → Sign In / Providers → Google*. In Supabase → *Authentication → URL
   Configuration*, add your site URL (e.g. `https://your-app.vercel.app`) and `http://localhost:3000`.
4. Put the Gemini key in `.env.local` for local runs, and in Vercel → *Settings → Environment Variables* as
   `GOOGLE_GENERATIVE_AI_API_KEY`. Never commit it.

```bash
npm install
npm run dev
```

To try it locally before Google sign-in is set up, add `NEXT_PUBLIC_AUTH_BYPASS=1` to `.env.local`.
Production always requires sign-in.

## Switching the AI model

All model choice lives in `src/lib/ai.ts`. Set `GEMINI_MODEL` to change the Gemini model, or edit that file to use
another provider supported by the Vercel AI SDK.
