"use client";

import { CalendarPlus, LoaderCircle } from "lucide-react";
import type { MonthlyChoice, MonthlyMatch } from "@/lib/data/monthly";
import type { TableInfo } from "@/lib/data/types";

const CHOICES: { value: MonthlyChoice; label: string }[] = [
  { value: "add", label: "Add to it" },
  { value: "replace", label: "Replace it" },
  { value: "both", label: "Keep both" },
];

const n = (x: number) => x.toLocaleString("en-IN");
const rows = (x: number) => `${n(x)} row${x === 1 ? "" : "s"}`;
const columns = (c: string[]) => `column${c.length > 1 ? "s" : ""} ${c.slice(0, 3).join(", ")}${c.length > 3 ? "…" : ""}`;
/** "Sales_Dec.xlsx", or "Sales_Dec.xlsx › North" when the file has several sheets. */
const from = (t: TableInfo) => [t.source, ...(t.addedFiles ?? [])].join(" + ");

/** What happens to the rows, in one line. */
function outcome(m: MonthlyMatch, older: TableInfo): string {
  if (m.choice === "both") return "Both stay as separate tables.";
  if (m.choice === "replace") return `${rows(m.newRows)} take the place of the ${rows(older.rowCount)} there now.`;
  const fresh = m.newRows - m.already;
  return `${rows(older.rowCount)} + ${n(fresh)} new = ${rows(older.rowCount + fresh)}.${m.already ? ` ${rows(m.already)} already there, so ${m.already === 1 ? "it is" : "they are"} not added twice.` : ""}`;
}

/** Shown after uploading a file with the same columns as one that is already here. */
export function MonthlyPanel({
  matches,
  tables,
  busy,
  onChoose,
  onSave,
}: {
  matches: MonthlyMatch[];
  tables: TableInfo[];
  busy: boolean;
  onChoose: (newer: string, choice: MonthlyChoice) => void;
  onSave: () => void;
}) {
  return (
    <section aria-label="Same columns as a file you already have" className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 sm:p-4 space-y-3 text-sm">
      <div className="flex items-start gap-2.5">
        <CalendarPlus className="mt-0.5 size-5 shrink-0 text-indigo-600" />
        <div className="min-w-0">
          <h3 className="font-semibold">Add to the earlier data, or replace it?</h3>
          <p className="text-zinc-600">
            {matches.length > 1 ? "These sheets have" : "This file has"} the same columns as data you already have.
          </p>
        </div>
      </div>
      <ul className="space-y-2">
        {matches.map((m) => {
          const older = tables.find((t) => t.name === m.older);
          const newer = tables.find((t) => t.name === m.newer);
          if (!older || !newer) return null;
          return (
            <li key={m.newer} className="rounded-lg bg-white p-3 space-y-2">
              <p className="break-words">
                <b className="font-semibold">{from(newer)}</b> <span className="text-zinc-500">into</span> <b className="font-semibold">{from(older)}</b>
              </p>
              <div role="radiogroup" aria-label={`What to do with ${newer.source}`} className="flex flex-wrap gap-1.5">
                {CHOICES.map((c) => (
                  <button
                    key={c.value}
                    role="radio"
                    aria-checked={m.choice === c.value}
                    disabled={busy}
                    onClick={() => onChoose(m.newer, c.value)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                      m.choice === c.value ? "border-black bg-black text-white" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-zinc-600">{outcome(m, older)}</p>
              {m.choice !== "both" && m.onlyNewer.length > 0 && <p className="text-xs text-amber-800">Only the new file has the {columns(m.onlyNewer)}.</p>}
              {m.choice !== "both" && m.onlyOlder.length > 0 && <p className="text-xs text-amber-800">The new file doesn&apos;t have the {columns(m.onlyOlder)}.</p>}
            </li>
          );
        })}
      </ul>
      <button onClick={onSave} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy && <LoaderCircle className="size-4 animate-spin" />} Done
      </button>
    </section>
  );
}
