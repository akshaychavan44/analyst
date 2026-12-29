"use client";

import { api } from "@/lib/reports/client";
import { createClient } from "@/lib/supabase/client";
import { uniqueName } from "./clean";
import { clearDevice, getMark, importCsv, keepOnDevice, rememberTable, setMark, tableCsv } from "./session";
import type { TableInfo } from "./types";

/**
 * Keeps an account's uploaded files the same on all its devices. Each file is saved once,
 * compressed, in the account's private cloud storage. Work runs one step at a time, in order.
 * Records lists are left out: they already live in the account.
 */
interface CloudFile {
  id: string;
  info: TableInfo;
  hash: string;
  bytes: number;
  url: string | null;
}
export interface CloudState {
  enabled: boolean | null;
  epoch: string | null;
  limit: number;
  files: CloudFile[];
}

export type CloudStatus =
  | { kind: "checking" | "off" | "ask" | "saving" | "saved" }
  | { kind: "error"; message: string };

/** The Ask page: which tables it shows, and how to add or drop one. */
export interface CloudPage {
  tables: () => TableInfo[];
  taken: Set<string>;
  onAdd: (t: TableInfo) => void;
  onRemove: (name: string) => Promise<void>;
  onStatus: (s: CloudStatus) => void;
}

let page: CloudPage | null = null;
let queue: Promise<void> = Promise.resolve();
let epoch: string | null = null; // set once the account's list has been read and cloud saving is on
let lastPull = 0;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function enqueue(step: (p: CloudPage) => Promise<void>): Promise<void> {
  queue = queue.then(async () => {
    if (!page) return;
    const p = page;
    try {
      await step(p);
    } catch (e) {
      p.onStatus({ kind: "error", message: message(e) });
    }
  });
  return queue;
}

export function attachPage(p: CloudPage): () => void {
  page = p;
  return () => {
    if (page === p) page = null;
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function upload(t: TableInfo, csv: string, hash: string, forEpoch: string): Promise<void> {
  const blob = await new Response(new Blob([csv]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
  const id = crypto.randomUUID();
  const { path, token } = await api<{ path: string; token: string }>("/api/files", {
    method: "POST",
    body: JSON.stringify({ id, hash, bytes: blob.size, info: t }),
  });
  const { error } = await createClient()
    .storage.from("datasets")
    .uploadToSignedUrl(path, token, blob, { upsert: true, contentType: "application/gzip" });
  if (error) throw new Error(error.message);
  await api(`/api/files/${id}`, { method: "PUT" });
  await setMark(t.name, { id, epoch: forEpoch });
}

async function downloadCsv(f: CloudFile): Promise<string> {
  if (!f.url) throw new Error("its cloud copy could not be opened");
  const res = await fetch(f.url);
  if (!res.ok || !res.body) throw new Error("the download failed");
  return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
}

/** Brings this device and the account in line: new files down, unsaved files up, removed files out. */
export function pullCloud(): Promise<void> {
  return enqueue(async (p) => {
    lastPull = Date.now();
    const state = await api<CloudState>("/api/files");
    epoch = state.enabled ? state.epoch : null;
    if (!epoch) return p.onStatus({ kind: state.enabled === null ? "ask" : "off" });

    const problems: string[] = [];
    const here = new Set<string>();
    const unsaved: TableInfo[] = [];
    for (const t of p.tables()) {
      if (t.recordsListId) continue;
      const mark = await getMark(t.name);
      if (mark?.epoch !== epoch) unsaved.push(t);
      else if (state.files.some((f) => f.id === mark.id)) here.add(mark.id);
      else await p.onRemove(t.name); // removed on another device
    }

    for (const f of state.files) {
      if (here.has(f.id)) continue;
      // The very same file may already be here, added on both devices before they were linked.
      let twin = -1;
      for (let i = 0; i < unsaved.length && twin < 0; i++) {
        const t = unsaved[i];
        if (t.source === f.info.source && t.rowCount === f.info.rowCount && (await sha256(await tableCsv(t.name))) === f.hash) twin = i;
      }
      if (twin >= 0) {
        await setMark(unsaved[twin].name, { id: f.id, epoch });
        unsaved.splice(twin, 1);
        continue;
      }
      const name = uniqueName(f.info.name, p.taken);
      try {
        const info = { ...f.info, name };
        await importCsv(info, await downloadCsv(f));
        await rememberTable(info);
        await setMark(name, { id: f.id, epoch });
        p.onAdd(info);
      } catch (e) {
        p.taken.delete(name);
        problems.push(`${f.info.name}: ${message(e)}`);
      }
    }

    for (const t of unsaved) {
      try {
        await save(p, t.name);
      } catch (e) {
        problems.push(`${t.name}: ${message(e)}`);
      }
    }
    p.onStatus(problems.length ? { kind: "error", message: problems.join(" · ") } : { kind: "saved" });
  });
}

async function save(p: CloudPage, name: string): Promise<void> {
  const t = p.tables().find((x) => x.name === name);
  if (!t || t.recordsListId || !epoch) return;
  if ((await getMark(name))?.epoch === epoch) return;
  p.onStatus({ kind: "saving" });
  const csv = await tableCsv(name);
  await upload(t, csv, await sha256(csv), epoch);
}

/** Saves a table that was just added. */
export function pushCloud(name: string): Promise<void> {
  return enqueue(async (p) => {
    if (!epoch) return;
    await save(p, name);
    p.onStatus({ kind: "saved" });
  });
}

/** Deletes a removed table's cloud copy, so it goes away on the other devices too. */
export function forgetCloud(name: string): Promise<void> {
  return enqueue(async () => {
    const mark = await getMark(name);
    if (!mark) return;
    if (mark.epoch === epoch) {
      try {
        await api(`/api/files/${mark.id}`, { method: "DELETE" });
      } catch (e) {
        throw new Error(`${name} could not be removed from the cloud, so it will come back. ${message(e)}`);
      }
    }
    await setMark(name, null);
  });
}

/** Looks for changes from other devices when the person comes back to the page. */
export function pullIfStale(): void {
  if (Date.now() - lastPull > 60_000) void pullCloud();
}

export const cloudSummary = () => api<CloudState>("/api/files?summary=1");
export const setCloud = (enabled: boolean) => api("/api/files", { method: "PATCH", body: JSON.stringify({ enabled }) });

/**
 * Before signing out: when "Keep my files on this device" is off, uploads still running get up
 * to 20 seconds to finish, then this device is cleared. Otherwise files stay for the next sign-in.
 */
export async function clearUnlessKept(): Promise<void> {
  if (keepOnDevice()) return;
  await Promise.race([queue, new Promise((r) => setTimeout(r, 20_000))]);
  await clearDevice();
}
