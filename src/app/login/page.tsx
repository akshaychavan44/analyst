"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/config";

const ERRORS: Record<string, string> = {
  "sign-in-failed": "Sign-in did not complete. Please try again.",
  "not-configured": "Sign-in is not set up yet. Add the Supabase keys (see README).",
};

export default function LoginPage() {
  return (
    <Suspense>
      <LoginCard />
    </Suspense>
  );
}

function LoginCard() {
  const params = useSearchParams();
  const code = params.get("error");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(code ? (ERRORS[code] ?? "Something went wrong.") : null);

  async function signIn() {
    if (!supabaseConfigured) {
      setError(ERRORS["not-configured"]);
      return;
    }
    setLoading(true);
    const next = params.get("next") ?? "/workspace";
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setError(error.message);
      setLoading(false);
    }
  }

  return (
    <main className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 p-8 shadow-sm text-center space-y-5">
        <h1 className="text-2xl font-bold">📊 Analyst</h1>
        <p className="text-sm text-zinc-600">Sign in to start analysing your data.</p>
        <button
          onClick={signIn}
          disabled={loading}
          className="w-full rounded-lg border border-zinc-300 px-4 py-2.5 font-medium hover:bg-zinc-50 disabled:opacity-50"
        >
          {loading ? "Opening Google…" : "Continue with Google"}
        </button>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </main>
  );
}
