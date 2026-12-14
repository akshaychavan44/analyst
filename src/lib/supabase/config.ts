// Public values (safe to commit): the project URL and the *publishable* key.
// Environment variables override them, e.g. for a separate test project.
export const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://izygwfufxikfnsjwfhsb.supabase.co";
export const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_9wFDGFGJ1SzCEsve9QFBsA_KpxK-qjl";

/** True when the Supabase project keys are set. */
export const supabaseConfigured = Boolean(supabaseUrl && supabaseKey);

/**
 * Set NEXT_PUBLIC_AUTH_BYPASS=1 on a local dev machine to skip sign-in while
 * testing. It never applies in production.
 */
export const authBypass =
  process.env.NEXT_PUBLIC_AUTH_BYPASS === "1" && process.env.NODE_ENV !== "production";
