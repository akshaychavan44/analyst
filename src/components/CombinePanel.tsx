"use client";

import { useEffect, useState } from "react";
import { Combine, LoaderCircle, Rows3, Search, TriangleAlert, X } from "lucide-react";
import { appendTables, lookupJoin, suggestKeys } from "@/lib/data/combine";
import type { TableInfo } from "@/lib/data/types";

type Mode = "append" | "lookup";

const field = "w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30";
const label = "block text-xs font-medium text-zinc-600 mb-1";

/** "Combine data" panel: append tables from several files, or look up columns from one table into another. */
export function CombinePanel({
  tables,
  taken,
  onDone,
  onClose,
}: {
  tables: TableInfo[];
  taken: { current: Set<string> };
  onDone: (t: TableInfo, message: string) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>("lookup");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  // Append
  const [picked, setPicked] = useState<string[]>([]);
  const [appendName, setAppendName] = useState("combined_data");

  // Lookup
  const [base, setBase] = useState(tables[0]?.name ?? "");
  const [look, setLook] = useState(tables[1]?.name ?? "");
  const [baseKey, setBaseKey] = useState("");
  const [lookKey, setLookKey] = useState("");
  const [bring, setBring] = useState<string[]>([]);
  const [keep, setKeep] = useState<"all" | "matched">("all");

  const baseT = tables.find((t) => t.name === base);
  const lookT = tables.find((t) => t.name === look);

  // Guess the matching columns whenever the two tables change.
  useEffect(() => {
    if (!baseT || !lookT || baseT.name === lookT.name) return;
    let live = true;
    suggestKeys(baseT, lookT).then((k) => {
      if (!live) return;
      const bk = k?.aKey ?? baseT.columns[0]?.name ?? "";
      const lk = k?.bKey ?? lookT.columns[0]?.name ?? "";
      setBaseKey(bk);
      setLookKey(lk);
      const baseNames = new Set(baseT.columns.map((c) => c.name));
      setBring(lookT.columns.map((c) => c.name).filter((c) => c !== lk && !baseNames.has(c)));
    });
    return () => {
      live = false;
    };
  }, [baseT, lookT]);

  async function run() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (mode === "append") {
        const out = await appendTables(picked, tables, appendName, taken.current);
        const warn = out.partialColumns.length
          ? ` ${out.partialColumns.length} column(s) exist only in some files and are blank for the others: ${out.partialColumns
              .slice(0, 5)
              .map((p) => p.column)
              .join(", ")}${out.partialColumns.length > 5 ? "…" : ""}.`
          : " All files had the same columns.";
        const msg = `Stacked ${picked.length} tables into “${out.table.name}” (${out.table.rowCount.toLocaleString()} rows). A source_table column says which file each row came from.${warn}`;
        setResult(msg);
        onDone(out.table, msg);
      } else {
        if (base === look) throw new Error("Pick two different tables.");
        const out = await lookupJoin({ base, baseKey, lookup: look, lookupKey: lookKey, bring, keep, newName: `${base}_with_${look}` }, tables, taken.current);
        const parts = [
          `Made “${out.table.name}” (${out.table.rowCount.toLocaleString()} rows): ${out.matched.toLocaleString()} rows found a match in ${look}.`,
          out.notFound > 0 &&
            `${out.notFound.toLocaleString()} ${keep === "all" ? "rows had no match (like #N/A in Excel), left blank" : "rows had no match and were left out"}. For example: ${out.notFoundSample.slice(0, 5).join(", ")}.`,
          out.repeatedKeys > 0 && `${out.repeatedKeys} ${lookKey} value(s) appear more than once in ${look}; the first one was used, like XLOOKUP.`,
        ].filter(Boolean);
        const msg = parts.join(" ");
        setResult(msg);
        onDone(out.table, msg);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-100">
        <h2 className="flex items-center gap-2 font-semibold text-sm">
          <Combine className="size-4 text-indigo-600" /> Combine data from several files
        </h2>
        <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2">
          {(
            [
              ["lookup", Search, "Look up (VLOOKUP)", "Bring columns from another file by a matching ID"],
              ["append", Rows3, "Append", "Stack files with the same columns, one under another"],
            ] as const
          ).map(([m, Icon, title, sub]) => (
            <button
              key={m}
              onClick={() => { setMode(m); setResult(null); setError(null); }}
              className={`text-left rounded-xl border p-3 transition ${mode === m ? "border-indigo-400 bg-indigo-50/60 ring-2 ring-indigo-500/10" : "border-zinc-200 hover:border-zinc-300"}`}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Icon className="size-4 text-indigo-600" /> {title}
              </span>
              <span className="block text-xs text-zinc-500 mt-0.5">{sub}</span>
            </button>
          ))}
        </div>

        {mode === "append" ? (
          <div className="space-y-3">
            <div>
              <span className={label}>Tables to stack</span>
              <div className="flex flex-wrap gap-1.5">
                {tables.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => setPicked((p) => toggle(p, t.name))}
                    className={`rounded-full border px-2.5 py-1 text-xs font-mono ${picked.includes(t.name) ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-zinc-200 text-zinc-500"}`}
                  >
                    {t.name} · {t.rowCount.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className={label}>Name of the combined table</label>
              <input value={appendName} onChange={(e) => setAppendName(e.target.value)} className={field} />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <div>
                  <label className={label}>Main table (keeps its rows)</label>
                  <select value={base} onChange={(e) => setBase(e.target.value)} className={field}>
                    {tables.map((t) => (
                      <option key={t.name}>{t.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label}>Match on this column</label>
                  <select value={baseKey} onChange={(e) => setBaseKey(e.target.value)} className={field}>
                    {baseT?.columns.map((c) => (
                      <option key={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <div>
                  <label className={label}>Look up in</label>
                  <select value={look} onChange={(e) => setLook(e.target.value)} className={field}>
                    {tables.map((t) => (
                      <option key={t.name}>{t.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label}>…where this column is the same</label>
                  <select value={lookKey} onChange={(e) => setLookKey(e.target.value)} className={field}>
                    {lookT?.columns.map((c) => (
                      <option key={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            {lookT && (
              <div>
                <span className={label}>Columns to bring over</span>
                <div className="flex flex-wrap gap-1.5">
                  {lookT.columns
                    .filter((c) => c.name !== lookKey)
                    .map((c) => (
                      <button
                        key={c.name}
                        onClick={() => setBring((b) => toggle(b, c.name))}
                        className={`rounded-full border px-2.5 py-1 text-xs font-mono ${bring.includes(c.name) ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-zinc-200 text-zinc-500"}`}
                      >
                        {c.name}
                      </button>
                    ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={keep === "all"} onChange={() => setKeep("all")} /> Keep every row (blank if not found)
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={keep === "matched"} onChange={() => setKeep("matched")} /> Only rows found in both
              </label>
            </div>
          </div>
        )}

        {error && (
          <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-2.5">
            <TriangleAlert className="size-4 mt-0.5 shrink-0" /> {error}
          </p>
        )}
        {result && <p className="text-sm text-emerald-800 bg-emerald-50 rounded-lg p-2.5">{result}</p>}

        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-zinc-500">Tip: you can also just ask, e.g. “add each employee’s department from the HR file”.</p>
          <button
            onClick={run}
            disabled={busy || (mode === "append" ? picked.length < 2 : !baseKey || !lookKey)}
            className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3.5 py-2 text-sm font-medium text-white disabled:opacity-50 shrink-0"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />} {mode === "append" ? "Append tables" : "Combine"}
          </button>
        </div>
      </div>
    </section>
  );
}
