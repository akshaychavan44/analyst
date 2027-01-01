"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChartColumn, CircleCheck, CircleX, Download, LoaderCircle, Pause, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { expectText, findMistake, QUESTIONS, TEST_FILE, type AccuracyQuestion } from "@/lib/accuracy/match";
import { AiLimitError, answerQuestion } from "@/lib/data/answer";
import { runQuery } from "@/lib/data/duckdb";
import { downloadExcel } from "@/lib/data/export";
import { dropTable, loadFile } from "@/lib/data/load";
import type { TableInfo } from "@/lib/data/types";
import { api } from "@/lib/reports/client";
import { AppHeader } from "./AppHeader";
import { Notice, PageHeader, Panel, Stat } from "./ui";

interface Outcome {
  /** null = right. */
  mistake: string | null;
  /** The label the Ask page would have shown. */
  label: "checked" | "verify" | "none";
  sql: string;
}
type Outcomes = Record<number, Outcome>;

const STORE = "asksheet-accuracy";
/** The free Gemini plan allows only so many requests a minute, so there is a gap between questions. */
const GAP_MS = 5_000;
const LIMIT_WAIT_S = 65;
const LABEL = { checked: "Checked ✓", verify: "Please verify", none: "No label" } as const;

const load = (): Outcomes => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Outcomes;
  } catch {
    return {};
  }
};

/** Admin page: asks the real AI 100 questions about the demo file and compares each answer with the right one. */
export function AccuracyTest({ email }: { email: string | null }) {
  const [access, setAccess] = useState<"checking" | "yes" | "no">("checking");
  const [outcomes, setOutcomes] = useState<Outcomes>({});
  const [now, setNow] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const stop = useRef(false);
  const tables = useRef<TableInfo[]>([]);

  useEffect(() => {
    api("/api/accuracy")
      .then(() => {
        setOutcomes(load());
        setAccess("yes");
      })
      .catch(() => setAccess("no"));
    return () => {
      stop.current = true;
      const mine = tables.current;
      tables.current = [];
      mine.forEach((t) => void dropTable(t.name));
    };
  }, []);

  const done = QUESTIONS.filter((q) => outcomes[q.id]);
  const wrong = done.filter((q) => outcomes[q.id].mistake);
  const right = done.length - wrong.length;
  const unnoticed = wrong.filter((q) => outcomes[q.id].label === "checked").length;
  const running = now !== null;

  function keep(next: Outcomes) {
    setOutcomes(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  }

  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const until = Date.now() + ms;
      const tick = () => (stop.current || Date.now() >= until ? resolve() : setTimeout(tick, Math.min(250, until - Date.now())));
      tick();
    });

  async function run(start: Outcomes) {
    stop.current = false;
    setStopped(null);
    let results = start;
    keep(results);
    try {
      if (!tables.current.length) {
        setNow("Opening the demo file…");
        const res = await fetch("/demo/AskSheet_Demo.xlsx");
        if (!res.ok) throw new Error("The demo file could not be opened. Reload the page and try again.");
        // Never touches the person's own tables: names already in use are left alone.
        const used = new Set((await runQuery("SELECT table_name AS n FROM information_schema.tables")).rows.map((r) => String(r.n)));
        tables.current = await loadFile(new File([await res.blob()], TEST_FILE), used);
      }
      let failedInARow = 0;
      for (const q of QUESTIONS) {
        if (stop.current) break;
        if (results[q.id]) continue;
        const gap = pause(GAP_MS);
        const outcome = await askOne(q);
        if (!outcome) break;
        failedInARow = outcome.sql || outcome.label !== "none" || !outcome.mistake?.startsWith("No answer") ? 0 : failedInARow + 1;
        if (failedInARow === 3) throw new Error(`${outcome.mistake} This happened three times in a row, so the test stopped.`);
        results = { ...results, [q.id]: outcome };
        keep(results);
        await gap;
      }
    } catch (e) {
      setStopped(e instanceof Error ? e.message : String(e));
    } finally {
      setNow(null);
      report(results);
    }
  }

  /** null when the test has to stop (paused, or the day's free limit is used up). */
  async function askOne(q: AccuracyQuestion): Promise<Outcome | null> {
    for (let attempt = 0, limits = 0; ; ) {
      setNow(`Question ${q.id} of ${QUESTIONS.length}: ${q.question}`);
      try {
        const a = await answerQuestion(q.question, tables.current);
        if (stop.current && !tables.current.length) return null;
        return {
          mistake: a.error ? `The query failed: ${a.error}`.slice(0, 400) : (findMistake(q.expect, a.result, a.explanation)?.slice(0, 400) ?? null),
          label: a.check?.status ?? "none",
          sql: a.sql,
        };
      } catch (e) {
        if (stop.current) return null;
        if (e instanceof AiLimitError) {
          if (++limits > 2) {
            setStopped("The free Gemini limit for today is used up. Your results are saved: come back tomorrow and press Continue.");
            return null;
          }
          for (let s = LIMIT_WAIT_S; s > 0 && !stop.current; s--) {
            setNow(`The free Gemini limit for this minute is used up. Going on in ${s} seconds…`);
            await pause(1000);
          }
          if (stop.current) return null;
        } else if (++attempt > 1) {
          return { mistake: `No answer: ${e instanceof Error ? e.message : String(e)}`.slice(0, 400), label: "none", sql: "" };
        } else await pause(10_000);
      }
    }
  }

  function report(results: Outcomes) {
    const all = QUESTIONS.filter((q) => results[q.id]);
    if (!all.length) return;
    const bad = all.filter((q) => results[q.id].mistake);
    void api("/api/accuracy", {
      method: "POST",
      body: JSON.stringify({
        right: all.length - bad.length,
        total: all.length,
        wrong: bad.map((q) => ({ id: q.id, label: results[q.id].label, mistake: results[q.id].mistake, sql: results[q.id].sql.replace(/\s+/g, " ").slice(0, 1500) })),
      }),
    }).catch(() => {});
  }

  const download = () =>
    downloadExcel(
      {
        columns: ["No", "Topic", "Question", "Right answer", "Result", "What was wrong", "Label shown", "SQL"].map((name) => ({ name, type: "VARCHAR" })),
        rows: done.map((q) => ({
          No: q.id,
          Topic: q.topic,
          Question: q.question,
          "Right answer": expectText(q.expect),
          Result: outcomes[q.id].mistake ? "Wrong" : "Right",
          "What was wrong": outcomes[q.id].mistake ?? "",
          "Label shown": LABEL[outcomes[q.id].label],
          SQL: outcomes[q.id].sql,
        })),
      },
      "AskSheet accuracy test: 100 questions on the demo file",
      "",
    );

  const button = "inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-50";
  const shown = showAll ? done : wrong;

  return (
    <div className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <AppHeader email={email} active="settings" />
      <main className="w-full max-w-5xl mx-auto px-4 pt-6 pb-28 sm:py-10 space-y-6">
        <PageHeader
          title="Accuracy test"
          subtitle="Asks the real AI 100 questions about the demo file and compares every answer with the right one."
          actions={
            <Link href="/proof" className="text-sm font-medium text-indigo-700 hover:underline">
              See the public proof page
            </Link>
          }
        />
        {access === "checking" && (
          <p className="flex items-center gap-2 text-sm text-zinc-500">
            <LoaderCircle className="size-4 animate-spin" /> One moment…
          </p>
        )}
        {access === "no" && <Notice tone="warn" icon={<TriangleAlert className="size-4" />}>Only the admin can use this page.</Notice>}
        {access === "yes" && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              <Stat label="Asked" value={`${done.length} of ${QUESTIONS.length}`} />
              <Stat label="Right" value={right} tone={right ? "good" : "default"} />
              <Stat label="Wrong" value={wrong.length} tone={wrong.length ? "warn" : "default"} />
              <Stat label="Wrong, no warning" value={unnoticed} tone={unnoticed ? "warn" : "default"} />
            </div>

            <Panel icon={<ChartColumn className="size-4" />} title={running ? "Testing…" : done.length === QUESTIONS.length ? "Finished" : "Run the test"} bodyClassName="space-y-4 text-sm">
              <div className="h-2 rounded-full bg-zinc-100 overflow-hidden flex" role="progressbar" aria-valuenow={done.length} aria-valuemax={QUESTIONS.length}>
                <div className="bg-emerald-500 transition-all" style={{ width: `${(right / QUESTIONS.length) * 100}%` }} />
                <div className="bg-amber-500 transition-all" style={{ width: `${(wrong.length / QUESTIONS.length) * 100}%` }} />
              </div>
              {now && (
                <p className="flex items-start gap-2" aria-live="polite">
                  <LoaderCircle className="size-4 mt-0.5 shrink-0 animate-spin text-indigo-600" /> {now}
                </p>
              )}
              {stopped && <Notice tone="warn" icon={<TriangleAlert className="size-4" />}>{stopped}</Notice>}
              {!running && done.length < QUESTIONS.length && (
                <p className="text-zinc-600">
                  It takes about 10 minutes and uses about 100 of today&apos;s free Gemini requests. Keep this page open. You can pause and continue
                  later. Your own files are not used.
                </p>
              )}
              {!running && unnoticed > 0 && (
                <p className="text-zinc-600">“Wrong, no warning” counts wrong answers that still showed “Checked ✓”. These matter most.</p>
              )}
              <div className="flex flex-wrap gap-2">
                {running ? (
                  <button
                    onClick={() => {
                      stop.current = true;
                      setNow("Stopping after this question…");
                    }}
                    className={`${button} bg-canvas hover:bg-zinc-100`}
                  >
                    <Pause className="size-4" /> Pause
                  </button>
                ) : (
                  <>
                    {done.length < QUESTIONS.length && (
                      <button onClick={() => run(outcomes)} className={`${button} btn-primary text-white`}>
                        <Play className="size-4" /> {done.length ? "Continue" : "Start the test"}
                      </button>
                    )}
                    {wrong.length > 0 && (
                      <button
                        onClick={() => run(Object.fromEntries(Object.entries(outcomes).filter(([, o]) => !o.mistake)))}
                        className={`${button} ${done.length < QUESTIONS.length ? "bg-canvas hover:bg-zinc-100" : "btn-primary text-white"}`}
                      >
                        <RotateCcw className="size-4" /> Ask the wrong ones again
                      </button>
                    )}
                    {done.length === QUESTIONS.length && (
                      <button onClick={() => run({})} className={`${button} bg-canvas hover:bg-zinc-100`}>
                        <RotateCcw className="size-4" /> Test all 100 again
                      </button>
                    )}
                    {done.length > 0 && (
                      <button onClick={download} className={`${button} bg-canvas hover:bg-zinc-100`}>
                        <Download className="size-4" /> Results in Excel
                      </button>
                    )}
                  </>
                )}
              </div>
            </Panel>

            {done.length > 0 && (
              <Panel
                title={showAll ? "All answers" : wrong.length ? "Wrong answers" : "No wrong answers so far"}
                actions={
                  <button onClick={() => setShowAll((v) => !v)} className="text-sm font-medium text-indigo-700 hover:underline">
                    {showAll ? "Show only the wrong ones" : "Show all answers"}
                  </button>
                }
              >
                <ul className="divide-y divide-zinc-100">
                  {shown.map((q) => {
                    const o = outcomes[q.id];
                    return (
                      <li key={q.id} className="flex gap-3 py-3 text-sm">
                        {o.mistake ? <CircleX className="size-5 shrink-0 text-amber-600" /> : <CircleCheck className="size-5 shrink-0 text-emerald-600" />}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-medium break-words">
                            {q.id}. {q.question}
                          </p>
                          <p className="text-zinc-600 break-words">Right answer: {expectText(q.expect)}</p>
                          {o.mistake && <p className="text-amber-800 break-words">{o.mistake}</p>}
                          <p className="text-xs text-zinc-500">{LABEL[o.label]}</p>
                          {o.sql && (
                            <details className="text-xs text-zinc-500">
                              <summary className="cursor-pointer">SQL it used</summary>
                              <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-canvas p-2 whitespace-pre-wrap">{o.sql}</pre>
                            </details>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}
          </>
        )}
      </main>
    </div>
  );
}
