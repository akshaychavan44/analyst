"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2, Link2Off, LoaderCircle, Share2, TriangleAlert } from "lucide-react";
import { api } from "@/lib/reports/client";
import type { Report, ShareLink } from "@/lib/reports/types";
import { Panel } from "./ui";

const button = "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50";

/** Dashboard → "Share": a view-only link for a manager without an account, and the switch to turn it off. */
export function SharePanel({ reports }: { reports: Report[] }) {
  const [link, setLink] = useState<ShareLink | null | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string[]>(reports.map((r) => r.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [canShare] = useState(() => typeof navigator !== "undefined" && "share" in navigator);

  useEffect(() => {
    let live = true;
    api<{ link: ShareLink | null }>("/api/share")
      .then(({ link: l }) => {
        if (!live) return;
        setLink(l);
        if (l) {
          setTitle(l.title);
          setPicked(l.report_ids);
        }
      })
      .catch((e) => live && (setLink(null), setError(e instanceof Error ? e.message : String(e))));
    return () => {
      live = false;
    };
  }, []);

  const url = link ? `${window.location.origin}/share/${link.token}` : "";
  const shown = reports.filter((r) => picked.includes(r.id)).map((r) => r.id);
  const changed = link && (title.trim() !== link.title || shown.length !== reports.filter((r) => link.report_ids.includes(r.id)).length || shown.some((id) => !link.report_ids.includes(id)));

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const save = () =>
    act(async () => {
      const { link: l } = await api<{ link: ShareLink }>("/api/share", { method: "PUT", body: JSON.stringify({ title: title.trim(), reports: shown }) });
      setNote(link ? "Saved. The link now shows this." : null);
      setLink(l);
      setTitle(l.title);
    });
  const stop = () =>
    act(async () => {
      await api("/api/share", { method: "DELETE" });
      setLink(null);
      setNote("The link is off. Nobody can open it any more.");
    });

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copying is blocked here. Press and hold the link to copy it.");
    }
  }

  return (
    <Panel
      icon={<Link2 className="size-5" />}
      title="Share with your manager"
      description="They open a view-only page with the reports you pick. They don’t need an account, and can’t change anything."
    >
      {link === undefined ? (
        <p className="flex items-center gap-2 text-sm text-zinc-500">
          <LoaderCircle className="size-4 animate-spin" /> Loading…
        </p>
      ) : (
        <div className="space-y-4 text-sm">
          {link && (
            <div className="rounded-xl bg-emerald-50 p-3 space-y-2.5">
              <p className="font-medium text-emerald-900">The link is on</p>
              <p className="select-all break-all rounded-lg bg-white px-3 py-2 font-mono text-xs">{url}</p>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={copy} className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 py-2 text-xs font-medium text-white">
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy link"}
                </button>
                {canShare && (
                  <button onClick={() => void navigator.share({ title: title || "Dashboard", url }).catch(() => {})} className={button}>
                    <Share2 className="size-3.5" /> Send
                  </button>
                )}
                <a href={url} target="_blank" rel="noopener noreferrer" className={button}>
                  <ExternalLink className="size-3.5" /> Open
                </a>
                <button onClick={stop} disabled={busy} className={`${button} text-red-600 hover:bg-red-50`}>
                  <Link2Off className="size-3.5" /> Switch off
                </button>
              </div>
              <p className="text-xs text-emerald-900/80">
                {link.opens ? `Opened ${link.opens} time${link.opens > 1 ? "s" : ""}, last on ${new Date(link.last_opened_at!).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.` : "Not opened yet."} If you switch it off,
                it stops at once. Switching on again makes a new link.
              </p>
            </div>
          )}
          <label className="block">
            <span className="block text-xs font-medium text-zinc-600 mb-1">Title on the page</span>
            <input
              value={title}
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Dashboard"
              className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </label>
          <fieldset>
            <legend className="text-xs font-medium text-zinc-600 mb-1">Reports they can see</legend>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {reports.map((r) => (
                <label key={r.id} className="flex items-start gap-2 py-1.5">
                  <input
                    type="checkbox"
                    checked={picked.includes(r.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))}
                    className="mt-0.5 size-4 shrink-0 accent-black"
                  />
                  <span className="min-w-0 break-words">{r.title}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {(!link || changed) && (
            <button onClick={save} disabled={busy || !shown.length} className="inline-flex items-center gap-1.5 rounded-lg btn-primary px-4 py-2 font-medium text-white disabled:opacity-50">
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Link2 className="size-4" />} {link ? "Save changes" : "Make the link"}
            </button>
          )}
          {note && <p className="text-emerald-700">{note}</p>}
          <p className="flex items-start gap-1.5 text-xs text-zinc-500">
            <TriangleAlert className="size-3.5 mt-px shrink-0" /> Anyone who gets this link can see these reports, so send it only to people who may see the numbers. New reports are not shown until you tick them.
          </p>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Panel>
  );
}
