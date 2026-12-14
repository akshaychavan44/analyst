# Analyst

Your AI MIS analyst. Upload Excel or link a Google Sheet, let it clean the data, ask a question in plain
English, and get a table, a chart, the SQL it used, and an Excel download.

Everything runs on free plans with no credit card: Vercel Hobby, Supabase Free, Google Gemini free tier.

## How it works

- **Your data stays in your browser.** Files are read and queried on your own computer with DuckDB.
  Only column names and a few sample rows per table (whole sheet if it is tiny, like a data dictionary) go to the AI so it can write the SQL.
- **Auto-clean** on every upload: trims text, blanks out `NA`/`-`, fixes numbers like `₹1,20,000` and `(500)`,
  turns `DD/MM/YYYY` into real dates, drops empty rows/columns and exact duplicate rows, and tidies column names.
- **Ask → SQL → table + chart.** If the AI's SQL fails, it automatically gets one chance to fix it.
  You can also edit the SQL and run it yourself. Only read-only `SELECT` queries are allowed.

## Phase 1 (this version)

Email + password sign-in · Excel/CSV upload (each Excel sheet becomes a table) · Google Sheet link · auto-clean + preview ·
plain-English questions · table, chart and SQL · download as Excel.

## Phase 2: reports, dashboard, schedules, alerts

- **Save as report:** any answer can be saved. Saving keeps the question, its SQL and a private copy of the tables it
  uses (Supabase Storage, bucket `datasets`, created automatically). Google Sheet tables are re-read live every run.
- **Dashboard** (`/dashboard`): every saved report as a live chart/table, re-run on the latest data. Download as
  Excel or PDF, email now, upload a new version of an Excel/CSV table and all reports using it update.
- **Schedules:** daily, weekly (pick the day) or monthly (pick the date). One Vercel cron job runs at 02:30 UTC
  (about 8 AM India time, Vercel Hobby allows one run a day) and emails every report that is due, with Excel and/or PDF.
- **Alerts:** "email me if the latest *sales* drops by 20%" (last row vs the row before), or "the total of … goes
  below/above …". Checked every morning by the same cron job.
- Reports re-run on the server with native DuckDB (`@duckdb/node-api`), so results match the browser. File and
  network access is switched off before a saved query runs.
- Tables (`datasets`, `reports`, `alerts`) are created automatically on first use through `POSTGRES_URL`, which the
  Supabase–Vercel integration already set. Row-level security is on and only the server reads them.

## Setup (all free)

1. **Gemini key:** go to https://aistudio.google.com/apikey and create a key. Put it in `.env.local` for local runs
   and in Vercel → *Settings → Environment Variables* as `GOOGLE_GENERATIVE_AI_API_KEY`. Never commit it.
2. **Supabase:** already connected; the public URL and publishable key live in `src/lib/supabase/config.ts`.
   Sign-in uses email + password (with an email sign-in link as backup). To avoid the free email limit, turn off
   *Confirm email* in Supabase → *Authentication → Sign In / Providers → Email*.
3. **After deploying:** in Supabase → *Authentication → URL Configuration*, set *Site URL* to your Vercel address
   (e.g. `https://your-app.vercel.app`) and add `https://your-app.vercel.app/**` and `http://localhost:3000/**`
   to *Redirect URLs*, so the email link brings people back to the app.

4. **Email (free, no domain needed):** reports are sent from a Gmail account using a Google *app password*
   (Google Account → Security → 2-Step Verification on → App passwords). Add `GMAIL_USER` (the Gmail address) and
   `GMAIL_APP_PASSWORD` (the 16-letter code) in Vercel → Settings → Environment Variables, then redeploy.
   Gmail allows about 500 emails a day. Any other SMTP works with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`.
5. **Scheduled runs:** `CRON_SECRET` must be set in Vercel (any long random text) so only Vercel can start the daily job.

Note: Supabase's free built-in email sender allows only a few sign-in emails per hour. That's fine for a small team.

```bash
npm install
npm run dev
```

To try it locally without signing in, add `NEXT_PUBLIC_AUTH_BYPASS=1` to `.env.local`.
Production always requires sign-in.

## Switching the AI model

All model choice lives in `src/lib/ai.ts`. Set `GEMINI_MODEL` to pick a Gemini model (default: `gemini-3.5-flash-lite`, with automatic fallbacks if Google retires it), or edit that file to use
another provider supported by the Vercel AI SDK.
