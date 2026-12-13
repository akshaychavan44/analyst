export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** True when the Supabase project keys are set. */
export const supabaseConfigured = Boolean(supabaseUrl && supabaseKey);

/**
 * Sign-in is skipped only on a local dev machine without Supabase keys,
 * so the app can be tried before any accounts exist. Production always
 * requires sign-in.
 */
export const authBypass =
  !supabaseConfigured && process.env.NODE_ENV !== "production";
