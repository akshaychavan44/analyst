# Analyst

Your AI MIS analyst. Upload Excel or link a Google Sheet, let it clean the data, ask a question in plain
English, and get a table, a chart, the SQL it used, and an Excel download.

Everything runs on free plans with no credit card: Vercel Hobby, Supabase Free, Google Gemini free tier.

## How it works

- **Your data is private.** Files are read and queried in your own browser with DuckDB. If an account turns on
  cloud saving, a compressed private copy goes to Supabase Storage so the files show on all its devices
  (`src/lib/data/cloud.ts`, `/api/files`); it can be switched off in Settings, which deletes the copies.
  Only column names and a few sample rows per table (whole sheet if it is tiny, like a data dictionary) go to the AI so it can write the SQL.
  Pressing **Explain this** on an answer also sends that result (first 50 rows plus totals) to the AI.
- **Auto-clean** on every upload: trims text, blanks out `NA`/`-`, fixes numbers like `₹1,20,000` and `(500)`,
  turns `DD/MM/YYYY` into real dates, drops empty rows/columns and exact duplicate rows, and tidies column names.
- **Problems are fixed on upload** (`src/lib/data/autofix.ts`): duplicate rows and the same entry typed twice are removed,
  spellings made the same, phone numbers put in one format, and impossible dates, phones, emails and amounts corrected or cleared.
  Every change is listed with its old value (shield button), and **Download clean Excel** gives the clean file back with a
  *Changes made* sheet. Blanks and unusual values are left alone, and rows that share an ID but differ are kept for a person to
  confirm: the orange *to confirm* link shows only those rows, to keep, correct or remove (`src/lib/data/confirm.ts`). Live Google Sheets in saved reports get the same cleaning. `npm run test:clean` checks it, also before every build.
- **Monthly files** (`src/lib/data/monthly.ts`): when an uploaded file has the same columns as a table that is already here, AskSheet
  asks *Add to it, replace it, or keep both?* Rows already there are not added twice, the two are cleaned together, and saved
  reports that use the table are brought up to date.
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

## View-only share link

**Dashboard → Share** makes a link for someone without an account. It shows the last saved results of the reports the owner ticks,
and nothing else: no SQL, questions, notes, emails or other reports, and no query is run for a visitor (`src/lib/server/share.ts`,
`/share/[token]`). The link holds a random 256-bit token, is hidden from search engines, and **Switch off** deletes the token, so the
old address stops at once and never works again. It also stops when the owner's account is not approved any more.

## Ask by voice

The mic in the question box uses the browser's own speech recognition (free, no AI request), in English or Hindi. The words land in
the box so they can be corrected before asking. In Chrome the speech goes to Google, in Safari to Apple, to be turned into text. The
button is hidden in browsers without it (Firefox). Questions in Hindi or Hinglish are answered in the same language.

## Monthly report

**Get PDF** on the Ask page makes one PDF: main numbers, a 12-month chart, the change from last month, the target, breakdowns
(region, product, customer, …) and a short summary. AskSheet finds the sales table, date, amount and target by itself, looks up
names for IDs, and the person can change the choices under **Look first**. Everything is worked out by code in the browser, with no
AI request (`src/lib/monthly-report/`). `npm run test:report` checks it against separately calculated numbers, also before every build.

## Explain this

Every answer with a result has an **Explain this** button. Gemini then writes a 2 to 4 sentence summary of the calculated
numbers. It uses one AI request per tap and none unless it is pressed. Totals, averages, highest and lowest are worked out by
the app over all rows (`src/lib/data/explain.ts`), so the AI only words the answer (`src/lib/explain-core.ts`).

## Answer checks

Every answer to a question is checked by code (no extra AI call):

1. **Safety check** before the query runs: read-only, one query, only your own tables (not the database's settings), and a warning for inner joins that can leave rows out (`src/lib/data/answer-check.ts`, `sql-guard.ts`).
2. **Number check** after it runs: the AI says which number matters; the app re-counts it straight from the raw table with its own simple query and compares, row by row for grouped answers.
3. **Trust label**: "Checked ✓" when the re-count matches, "Please verify ⚠" with a short reason otherwise.
4. **Does it answer the question?** Even right numbers can miss it: three months instead of one total, two years without
   the difference, or only delivered orders when nobody asked for that. Then the AI is asked once more. If it still misses,
   the label says "Please verify ⚠" (`missesQuestion` in `src/lib/data/answer.ts`).
5. **Test set**: `npm run test:answers` runs 20 questions with known answers and 9 wrong-on-purpose queries on the sample files in `tests/answers/`. Add `-- --live` to also ask the real AI (needs `GOOGLE_GENERATIVE_AI_API_KEY`). It also runs automatically before every build, so a Vercel deploy stops if a check breaks.
6. **Proof**: the public page `/proof` shows the 100-question test, every right answer and the last result. The numbers are in
   `src/lib/accuracy/result.ts`; change them only after a finished test on `/accuracy`.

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
