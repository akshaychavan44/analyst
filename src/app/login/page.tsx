"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const ERRORS: Record<string, string> = {
  "sign-in-failed": "That sign-in link didn't work. It may have expired or been opened in a different browser. Please request a new one.",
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
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(code ? (ERRORS[code] ?? "Something went wrong.") : null);

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus("sending");
    const next = params.get("next") ?? "/workspace";
    const { error } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setError(
        /rate limit/i.test(error.message)
          ? "Too many sign-in emails were sent recently. Please wait a while and try again."
          : error.message,
      );
      setStatus("idle");
    } else {
      setStatus("sent");
    }
  }

  return (
    <main className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 p-8 shadow-sm text-center space-y-5">
        <h1 className="text-2xl font-bold">📊 Analyst</h1>
        {status === "sent" ? (
          <p className="text-sm text-zinc-700">
            Check your inbox at <strong>{email}</strong> and click the sign-in link. Open it in this same browser.
          </p>
        ) : (
          <>
            <p className="text-sm text-zinc-600">Enter your email and we&apos;ll send you a sign-in link. No password needed.</p>
            <form onSubmit={sendLink} className="space-y-3">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2.5"
              />
              <button
                disabled={status === "sending"}
                className="w-full rounded-lg bg-blue-600 text-white px-4 py-2.5 font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {status === "sending" ? "Sending…" : "Email me a sign-in link"}
              </button>
            </form>
          </>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </main>
  );
}
