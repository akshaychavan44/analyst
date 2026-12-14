import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authBypass, supabaseConfigured, supabaseKey, supabaseUrl } from "./config";

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a place that cannot set cookies; the proxy refreshes them.
        }
      },
    },
  });
}

/** Returns the signed-in user's id, or null. Used to guard API routes. */
export async function currentUserId(): Promise<string | null> {
  if (authBypass) return "local-dev";
  if (!supabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return (data?.claims?.sub as string | undefined) ?? null;
}

/** The signed-in user's id and email, or null. */
export async function currentUser(): Promise<{ id: string; email: string | null } | null> {
  if (authBypass) return { id: "00000000-0000-0000-0000-000000000001", email: process.env.DEV_EMAIL ?? null };
  if (!supabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const id = data?.claims?.sub as string | undefined;
  if (!id) return null;
  return { id, email: (data?.claims?.email as string | undefined) ?? null };
}
