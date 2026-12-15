"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  Contact,
  Download,
  FileUp,
  ListPlus,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { readFileTable } from "@/lib/data/load";
import type { Cell } from "@/lib/data/types";
import { api } from "@/lib/reports/client";
import {
  guessMapping,
  TEMPLATES,
  validateRecord,
  type FieldDef,
  type FieldType,
  type RecordData,
  type RecordList,
  type RecordRow,
} from "@/lib/records/fields";
import { AppHeader } from "./AppHeader";

const input = "w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30";
const btn = "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50";

const show = (v: RecordData[string] | undefined) => (v === null || v === undefined ? "" : String(v));

/** Records page: customer and employee lists kept as a database (add, edit, search, import, export, ask the AI). */
export function Records({ email }: { email: string | null }) {
  const [lists, setLists] = useState<RecordList[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RecordRow | "new" | null>(null);
  const [importing, setImporting] = useState(false);

  const list = lists?.find((l) => l.id === current) ?? null;

  const loadLists = useCallback(async () => {
    const d = await api<{ lists: RecordList[] }>("/api/records");
    setLists(d.lists);
    return d.lists;
  }, []);

  useEffect(() => {
    let live = true;
    api<{ lists: RecordList[] }>("/api/records")
      .then((d) => {
        if (!live) return;
        setLists(d.lists);
        setCurrent((c) => c ?? d.lists[0]?.id ?? null);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  const loadRows = useCallback(async (id: string, query: string) => {
    setLoading(true);
    try {
      const d = await api<{ rows: RecordRow[]; total: number }>(`/api/records/${id}?q=${encodeURIComponent(query)}`);
      setRows(d.rows);
      setTotal(d.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Search as you type (short pause so every key press isn't a request).
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => loadRows(current, q), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [current, q, loadRows]);

  async function refresh() {
    if (!current) return;
    await Promise.all([loadRows(current, q), loadLists()]);
  }

  async function exportExcel() {
    if (!list) return;
    const d = await api<{ rows: RecordRow[] }>(`/api/records/${list.id}?all=1`);
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(list.name.slice(0, 31));
    ws.columns = list.fields.map((f) => ({ header: f.label, key: f.key, width: Math.max(12, f.label.length + 4) }));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    for (const r of d.rows) ws.addRow(Object.fromEntries(list.fields.map((f) => [f.key, r.data[f.key] ?? null])));
    const blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${list.name}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function deleteList() {
    if (!list || !window.confirm(`Delete the list “${list.name}” and all ${list.count ?? 0} records? This cannot be undone.`)) return;
    await api(`/api/records/${list.id}`, { method: "DELETE" });
    const next = await loadLists();
    setCurrent(next[0]?.id ?? null);
    setRows([]);
  }

  async function deleteRow(r: RecordRow) {
    if (!list || !window.confirm("Delete this record?")) return;
    await api(`/api/records/${list.id}/rows/${r.id}`, { method: "DELETE" });
    refresh();
  }

  return (
    <div className="flex-1 flex flex-col bg-zinc-50 min-h-dvh">
      <AppHeader email={email} active="records" />
      <main className="px-4 pt-5 pb-24 sm:py-8 space-y-5 max-w-6xl w-full mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Records</h1>
            <p className="text-sm text-zinc-600">Customer and employee details in one place: checked when saved, searchable, and ready for questions.</p>
          </div>
          <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-800">
            <ListPlus className="size-4" /> New list
          </button>
        </div>

        {error && (
          <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-lg p-3">
            <TriangleAlert className="size-4 mt-0.5 shrink-0" /> {error}
          </p>
        )}
        {flash && (
          <div className="flex items-start justify-between gap-2 text-sm text-indigo-900 bg-indigo-50 rounded-lg p-3 whitespace-pre-line">
            <span>{flash}</span>
            <button onClick={() => setFlash(null)} aria-label="Close">
              <X className="size-4" />
            </button>
          </div>
        )}

        {creating && (
          <NewListForm
            onClose={() => setCreating(false)}
            onCreated={async (l) => {
              setCreating(false);
              await loadLists();
              setCurrent(l.id);
            }}
          />
        )}

        {lists && lists.length === 0 && !creating && (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center space-y-3">
            <p className="font-medium">Start a list</p>
            <p className="text-sm text-zinc-500">Pick a ready-made list, or make your own with “New list”.</p>
            <div className="flex flex-wrap justify-center gap-2">
              {(["customers", "employees"] as const).map((k) => (
                <button
                  key={k}
                  onClick={async () => {
                    const d = await api<{ list: RecordList }>("/api/records", { method: "POST", body: JSON.stringify({ name: TEMPLATES[k].name, template: k }) });
                    await loadLists();
                    setCurrent(d.list.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:border-indigo-300"
                >
                  {k === "customers" ? <Contact className="size-4" /> : <BriefcaseBusiness className="size-4" />} {TEMPLATES[k].name}
                </button>
              ))}
            </div>
          </div>
        )}

        {lists && lists.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {lists.map((l) => (
              <button
                key={l.id}
                onClick={() => {
                  setCurrent(l.id);
                  setQ("");
                  setEditing(null);
                  setImporting(false);
                }}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium ${l.id === current ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-zinc-200 bg-white text-zinc-600"}`}
              >
                {l.name} <span className="text-xs text-zinc-500">· {l.count ?? 0}</span>
              </button>
            ))}
          </div>
        )}

        {list && (
          <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-zinc-100">
              <div className="relative flex-1 min-w-48">
                <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${list.name.toLowerCase()} (name, phone, city…)`} className={`${input} pl-9`} />
              </div>
              <button onClick={() => setEditing("new")} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700">
                <Plus className="size-3.5" /> Add
              </button>
              <button onClick={() => setImporting((o) => !o)} className={btn}>
                <FileUp className="size-3.5" /> Import
              </button>
              <button onClick={exportExcel} className={btn}>
                <Download className="size-3.5" /> Excel
              </button>
              <Link href={`/workspace?records=${list.id}`} className={btn}>
                <Sparkles className="size-3.5 text-indigo-600" /> Ask AI
              </Link>
              <button onClick={deleteList} title="Delete list" className="grid place-items-center size-8 rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600">
                <Trash2 className="size-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {editing && (
                <RecordForm
                  key={editing === "new" ? "new" : editing.id}
                  list={list}
                  row={editing === "new" ? null : editing}
                  onClose={() => setEditing(null)}
                  onSaved={(msg) => {
                    setEditing(null);
                    setFlash(msg);
                    refresh();
                  }}
                />
              )}
              {importing && (
                <ImportPanel
                  list={list}
                  onClose={() => setImporting(false)}
                  onChanged={refresh}
                  onDone={(msg) => {
                    setImporting(false);
                    setFlash(msg);
                    refresh();
                  }}
                />
              )}

              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>
                  {loading ? "Loading…" : `${total.toLocaleString()} record${total === 1 ? "" : "s"}${q ? ` matching “${q}”` : ""}`}
                  {total > rows.length && ` · showing the latest ${rows.length}`}
                </span>
                {loading && <LoaderCircle className="size-4 animate-spin" />}
              </div>
              {rows.length > 0 ? (
                <div className="overflow-auto max-h-[60vh] rounded-lg border border-zinc-200">
                  <table className="min-w-full text-sm">
                    <thead className="bg-zinc-50 sticky top-0 z-10">
                      <tr>
                        {list.fields.map((f) => (
                          <th key={f.key} className="text-left font-semibold text-xs px-3 py-2 whitespace-nowrap">
                            {f.label}
                          </th>
                        ))}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-t border-zinc-100 hover:bg-zinc-50/60">
                          {list.fields.map((f) => (
                            <td key={f.key} className="px-3 py-1.5 whitespace-nowrap max-w-64 truncate">
                              {show(r.data[f.key])}
                            </td>
                          ))}
                          <td className="px-2 py-1 whitespace-nowrap text-right">
                            <button onClick={() => setEditing(r)} title="Edit" className="p-1.5 text-zinc-400 hover:text-indigo-600">
                              <Pencil className="size-3.5" />
                            </button>
                            <button onClick={() => deleteRow(r)} title="Delete" className="p-1.5 text-zinc-400 hover:text-red-600">
                              <Trash2 className="size-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                !loading && <p className="text-sm text-zinc-500">{q ? "Nothing matches that search." : "No records yet. Add one, or import an Excel/CSV file."}</p>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function FieldInput({ f, value, onChange }: { f: FieldDef; value: string; onChange: (v: string) => void }) {
  if (f.type === "choice") {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">—</option>
        {f.options?.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  const type = { date: "date", email: "email", phone: "tel", number: "text", text: "text" }[f.type];
  return <input type={type} inputMode={f.type === "number" ? "decimal" : undefined} value={value} onChange={(e) => onChange(e.target.value)} className={input} />;
}

function RecordForm({ list, row, onClose, onSaved }: { list: RecordList; row: RecordRow | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(list.fields.map((f) => [f.key, show(row?.data[f.key])])),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const check = validateRecord(list.fields, values);
    if (check.errors.length) return setErrors(check.errors);
    setBusy(true);
    setErrors([]);
    try {
      if (row) {
        await api(`/api/records/${list.id}/rows/${row.id}`, { method: "PATCH", body: JSON.stringify({ data: values }) });
        onSaved("Record updated.");
      } else {
        const out = await api<{ added: number; rejected: { errors: string[] }[] }>(`/api/records/${list.id}/rows`, {
          method: "POST",
          body: JSON.stringify({ rows: [values] }),
        });
        if (out.rejected.length) return setErrors(out.rejected[0].errors);
        onSaved("Record added.");
      }
    } catch (err) {
      setErrors([err instanceof Error ? err.message : String(err)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">{row ? "Edit record" : `New ${list.name.toLowerCase().replace(/s$/, "")}`}</h3>
        <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {list.fields.map((f) => (
          <label key={f.key} className="block">
            <span className="block text-xs font-medium text-zinc-600 mb-1">
              {f.label}
              {f.required && <span className="text-red-600"> *</span>}
            </span>
            <FieldInput f={f} value={values[f.key] ?? ""} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />
          </label>
        ))}
      </div>
      {errors.length > 0 && (
        <ul className="text-xs text-red-700 bg-red-50 rounded-lg p-2 list-disc pl-6">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <button disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
        {busy && <LoaderCircle className="size-4 animate-spin" />} Save
      </button>
    </form>
  );
}

function ImportPanel({
  list,
  onClose,
  onDone,
  onChanged,
}: {
  list: RecordList;
  onClose: () => void;
  onDone: (msg: string) => void;
  onChanged: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; columns: string[]; rows: Cell[][] } | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [mode, setMode] = useState<"add" | "update">("update");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<{ row: number; errors: string[] }[]>([]);

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    try {
      const t = await readFileTable(f);
      setFile({ name: f.name, ...t });
      setMapping(guessMapping(list.fields, t.columns));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function run() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const rows = file.rows.map((r) =>
        Object.fromEntries(
          list.fields.map((f) => {
            const col = mapping[f.key];
            const v = col ? r[file.columns.indexOf(col)] : null;
            return [f.key, typeof v === "boolean" ? String(v) : (v ?? null)];
          }),
        ),
      );
      let added = 0;
      let updated = 0;
      const bad: { row: number; errors: string[] }[] = [];
      for (let i = 0; i < rows.length; i += 2000) {
        const out = await api<{ added: number; updated: number; rejected: { row: number; errors: string[] }[] }>(`/api/records/${list.id}/rows`, {
          method: "POST",
          body: JSON.stringify({ rows: rows.slice(i, i + 2000), mode }),
        });
        added += out.added;
        updated += out.updated;
        // Row numbers as in the file: data starts on row 2, under the header.
        bad.push(...out.rejected.map((r) => ({ row: r.row + i + 1, errors: r.errors })));
      }
      if (bad.length) {
        onChanged();
        setRejected(bad);
        setFile(null);
        setError(`${added} added, ${updated} updated. ${bad.length} row${bad.length > 1 ? "s were" : " was"} not saved because of the problems below. Fix them in the file and import again.`);
      } else {
        onDone(`Import finished: ${added} added${updated ? `, ${updated} updated` : ""}.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const mapped = Object.values(mapping).filter(Boolean).length;

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">Import from Excel or CSV</h3>
        <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {!file && (
        <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white">
          <FileUp className="size-4" /> Choose file
        </button>
      )}
      {file && (
        <>
          <p className="text-xs text-zinc-600">
            {file.name}: {file.rows.length.toLocaleString()} rows. Match each field to a column in the file ({mapped} of {list.fields.length} matched automatically).
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {list.fields.map((f) => (
              <label key={f.key} className="block">
                <span className="block text-xs font-medium text-zinc-600 mb-1">
                  {f.label}
                  {f.required && <span className="text-red-600"> *</span>}
                </span>
                <select value={mapping[f.key] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value || null }))} className={input}>
                  <option value="">(leave blank)</option>
                  {file.columns.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {list.fields.some((f) => f.unique) && (
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={mode === "update"} onChange={() => setMode("update")} /> Update records whose ID already exists
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={mode === "add"} onChange={() => setMode("add")} /> Only add new (skip existing IDs)
              </label>
            </div>
          )}
          <button onClick={run} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy && <LoaderCircle className="size-4 animate-spin" />} Import {file.rows.length.toLocaleString()} rows
          </button>
        </>
      )}
      {error && (
        <p className="flex items-start gap-2 text-xs text-red-700 bg-red-50 rounded-lg p-2">
          <TriangleAlert className="size-3.5 mt-0.5 shrink-0" /> {error}
        </p>
      )}
      {rejected.length > 0 && (
        <div className="max-h-56 overflow-auto rounded-lg border border-zinc-200 bg-white">
          <table className="min-w-full text-xs">
            <thead className="bg-zinc-50 sticky top-0">
              <tr>
                <th className="text-left px-2.5 py-1.5">Row in file</th>
                <th className="text-left px-2.5 py-1.5">Problem</th>
              </tr>
            </thead>
            <tbody>
              {rejected.slice(0, 200).map((r) => (
                <tr key={r.row} className="border-t border-zinc-100">
                  <td className="px-2.5 py-1 font-mono">{r.row}</td>
                  <td className="px-2.5 py-1">{r.errors.join("; ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "choice", label: "Choice" },
];

function NewListForm({ onClose, onCreated }: { onClose: () => void; onCreated: (l: RecordList) => void }) {
  const [template, setTemplate] = useState<"customers" | "employees" | "custom">("customers");
  const [name, setName] = useState(TEMPLATES.customers.name);
  const [fields, setFields] = useState<(Omit<FieldDef, "key" | "options"> & { options: string })[]>([
    { label: "ID", type: "text", required: true, unique: true, options: "" },
    { label: "Name", type: "text", required: true, options: "" },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body =
        template === "custom"
          ? {
              name,
              fields: fields
                .filter((f) => f.label.trim())
                .map((f) => ({ ...f, options: f.type === "choice" ? f.options.split(",").map((o) => o.trim()).filter(Boolean) : undefined })),
            }
          : { name, template };
      const d = await api<{ list: RecordList }>("/api/records", { method: "POST", body: JSON.stringify(body) });
      onCreated(d.list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const setField = (i: number, p: Partial<(typeof fields)[number]>) => setFields((all) => all.map((f, n) => (n === i ? { ...f, ...p } : f)));

  return (
    <form onSubmit={create} className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-sm">New list</h2>
        <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["customers", "Customers"],
            ["employees", "Employees"],
            ["custom", "My own fields"],
          ] as const
        ).map(([k, label]) => (
          <button
            type="button"
            key={k}
            onClick={() => {
              setTemplate(k);
              if (k !== "custom") setName(TEMPLATES[k].name);
              else setName("");
            }}
            className={`rounded-full border px-3 py-1.5 text-sm ${template === k ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-zinc-200 text-zinc-600"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="List name, e.g. Vendors" className={input} />
      {template !== "custom" ? (
        <p className="text-xs text-zinc-500">
          Fields: {TEMPLATES[template].fields.map((f) => `${f.label}${f.required ? "*" : ""}`).join(", ")}. {TEMPLATES[template].fields[0].label} must be unique.
        </p>
      ) : (
        <div className="space-y-2">
          {fields.map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input value={f.label} onChange={(e) => setField(i, { label: e.target.value })} placeholder="Field name" className={`${input} flex-1 min-w-32`} />
              <select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })} className={`${input} w-28`}>
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              {f.type === "choice" && (
                <input value={f.options} onChange={(e) => setField(i, { options: e.target.value })} placeholder="Options, comma separated" className={`${input} flex-1 min-w-40`} />
              )}
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={Boolean(f.required)} onChange={(e) => setField(i, { required: e.target.checked })} /> Required
              </label>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={Boolean(f.unique)} onChange={(e) => setField(i, { unique: e.target.checked })} /> Unique
              </label>
              <button type="button" onClick={() => setFields((all) => all.filter((_, n) => n !== i))} className="text-zinc-400 hover:text-red-600" aria-label="Remove field">
                <X className="size-4" />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setFields((all) => [...all, { label: "", type: "text", options: "" }])} className={btn}>
            <Plus className="size-3.5" /> Add field
          </button>
        </div>
      )}
      {error && <p className="text-xs text-red-700 bg-red-50 rounded-lg p-2">{error}</p>}
      <button disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
        {busy && <LoaderCircle className="size-4 animate-spin" />} Create list
      </button>
    </form>
  );
}
