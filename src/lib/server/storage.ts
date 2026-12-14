import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/supabase/config";

const BUCKET = "datasets";
let admin: SupabaseClient | null = null;
let bucketReady: Promise<void> | null = null;

/** Server-only Supabase client with full access. Never sent to the browser. */
function adminClient(): SupabaseClient {
  if (!admin) {
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new Error("MISSING_SUPABASE_SECRET");
    admin = createClient(process.env.SUPABASE_URL || supabaseUrl, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const storage = adminClient().storage;
      const { data } = await storage.getBucket(BUCKET);
      if (data) return;
      const { error } = await storage.createBucket(BUCKET, { public: false, fileSizeLimit: "50MB" });
      if (error && !/already exists/i.test(error.message)) throw error;
    })().catch((e) => {
      bucketReady = null;
      throw e;
    });
  }
  return bucketReady;
}

export function datasetPath(userId: string, name: string): string {
  return `${userId}/${name}.csv`;
}

/** A one-time link the browser uses to upload a table straight to storage (skips Vercel's 4.5 MB limit). */
export async function signedUpload(path: string): Promise<{ path: string; token: string }> {
  await ensureBucket();
  const { data, error } = await adminClient().storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw error ?? new Error("Could not prepare the upload.");
  return { path: data.path, token: data.token };
}

export async function download(path: string): Promise<Uint8Array> {
  const { data, error } = await adminClient().storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`Saved data file is missing (${path}). Save the report again.`);
  return new Uint8Array(await data.arrayBuffer());
}

export async function removeFiles(paths: string[]): Promise<void> {
  if (paths.length) await adminClient().storage.from(BUCKET).remove(paths);
}

export const STORAGE_BUCKET = BUCKET;
