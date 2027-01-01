"use client";

import { useEffect, useState } from "react";
import { ChartColumn, Eye, Link2Off, LoaderCircle, Table2, TriangleAlert } from "lucide-react";
import { resolveChart } from "@/lib/charts/resolve";
import type { SharedDashboard } from "@/lib/reports/types";
import { BrandLogo } from "./BrandMark";
import { DataTable } from "./DataTable";
import { ResultChart } from "./ResultChart";
import { Notice, PageHeader } from "./ui";

type State = { kind: "loading" } | { kind: "off" } | { kind: "error" } | { kind: "ready"; data: SharedDashboard };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** What someone with the share link sees: the chosen reports, and nothing to change. */
export function SharedView({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    async function load(first: boolean) {
      try {
        const res = await fetch("/api/share/view", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, first }), cache: "no-store" });
        if (!live) return;
        if (res.status === 404) setState({ kind: "off" });
        else if (!res.ok) throw new Error(String(res.status));
        else {
          const data = (await res.json()) as SharedDashboard;
          if (live) setState({ kind: "ready", data });
        }
      } catch {
        // A page that is already showing stays as it is when the connection drops.
        if (live) setState((s) => (s.kind === "ready" ? s : { kind: "error" }));
      }
    }
    void load(true);
    // Coming back to the page gets the latest numbers, or closes it if the link was switched off meanwhile.
    const again = () => document.visibilityState === "visible" && void load(false);
    document.addEventListener("visibilitychange", again);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", again);
    };
  }, [token]);

  return (
    <div className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <BrandLogo />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-zinc-600">
          <Eye className="size-3.5" /> View only
        </span>
      </header>
      <main className="px-4 pt-4 pb-16 sm:py-8 space-y-6 max-w-6xl w-full mx-auto">
        {state.kind === "loading" && (
          <p className="flex items-center gap-2 text-sm text-zinc-500">
            <LoaderCircle className="size-4 animate-spin" /> Loading the dashboard…
          </p>
        )}
        {state.kind === "error" && (
          <Notice tone="error" icon={<TriangleAlert className="size-4" />}>
            The dashboard could not be loaded. Check your connection and open the link again.
          </Notice>
        )}
        {state.kind === "off" && (
          <div className="text-center rounded-3xl px-6 py-14 bg-white space-y-2">
            <span className="mx-auto grid place-items-center size-14 rounded-2xl bg-zinc-100 text-zinc-600">
              <Link2Off className="size-6" />
            </span>
            <h1 className="text-2xl font-medium tracking-[-0.02em] text-black pt-2">This link is not active</h1>
            <p className="text-sm text-zinc-600">It was switched off, or the address is not complete. Ask the person who sent it for a new one.</p>
          </div>
        )}
        {state.kind === "ready" && (
          <>
            <PageHeader title={state.data.title || "Dashboard"} />
            {state.data.reports.length === 0 && <p className="rounded-3xl bg-white p-6 text-sm text-zinc-600">There are no reports to show right now.</p>}
            <div className="grid xl:grid-cols-2 gap-5">
              {state.data.reports.map((r) => (
                <SharedReport key={r.id} report={r} />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function SharedReport({ report: r }: { report: SharedDashboard["reports"][number] }) {
  const [table, setTable] = useState(false);
  const chart = r.result ? resolveChart(r.chart, r.result) : r.chart;
  return (
    <section aria-label={r.title} className="rounded-3xl bg-white p-5 sm:p-6 space-y-3 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-snug">{r.title}</h2>
          {r.updated_at && <p className="mt-1 text-xs text-zinc-500">Updated {when(r.updated_at)}</p>}
        </div>
        {r.result && chart.type !== "none" && (
          <button
            onClick={() => setTable((t) => !t)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 px-2.5 py-1.5 hover:bg-zinc-50"
          >
            {table ? <ChartColumn className="size-3.5" /> : <Table2 className="size-3.5" />}
            {table ? "Chart" : "Table"}
          </button>
        )}
      </div>
      {r.explanation && <p className="text-sm text-zinc-600">{r.explanation}</p>}
      {r.result ? (
        chart.type !== "none" && !table ? <ResultChart spec={chart} result={r.result} /> : <DataTable columns={r.result.columns} rows={r.result.rows} limit={r.result.rows.length} />
      ) : (
        <p className="text-sm text-zinc-500">No numbers yet.</p>
      )}
      {r.result && r.rowCount > r.result.rows.length && (
        <p className="text-xs text-zinc-500">
          Showing the first {r.result.rows.length.toLocaleString("en-IN")} of {r.rowCount.toLocaleString("en-IN")} rows.
        </p>
      )}
    </section>
  );
}
