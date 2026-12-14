"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Mode = "signin" | "signup" | "link";

const ERRORS: Record<string, string> = {
  "sign-in-failed": "That link didn't work. It may have expired or been opened in a different browser. Please try again.",
};

function friendly(message: string): string {
  if (/rate limit/i.test(message)) return "Too many emails were sent recently. Please wait a while, or sign in with your password.";
  if (/invalid login credentials/i.test(message)) return "Wrong email or password.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email first (check your inbox).";
  if (/already registered/i.test(message)) return "This email already has an account. Sign in instead.";
  return message;
}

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
  const next = (() => {
    const n = params.get("next") ?? "/workspace";
    return n.startsWith("/") && !n.startsWith("//") ? n : "/workspace";
  })();

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(code ? (ERRORS[code] ?? "Something went wrong.") : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    const supabase = createClient();
    const redirect = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        window.location.assign(next);
        return;
      }
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirect },
        });
        if (error) throw error;
        if (data.session) {
          window.location.assign(next);
          return;
        }
        setNotice(`Account created. Check ${email} for a confirmation link, then sign in.`);
      } else {
        const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect } });
        if (error) throw error;
        setNotice(`Check ${email} and click the sign-in link. Open it in this same browser.`);
      }
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : String(err)));
    }
    setBusy(false);
  }

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      onClick={() => {
        setMode(m);
        setError(null);
        setNotice(null);
      }}
      className={`flex-1 py-2 text-sm font-medium border-b-2 ${mode === m ? "border-blue-600 text-blue-700" : "border-transparent text-zinc-500"}`}
    >
      {label}
    </button>
  );

  return (
    <main className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 p-8 shadow-sm space-y-5">
        <h1 className="text-2xl font-bold text-center">📊 Analyst</h1>
        {mode !== "link" && (
          <div className="flex">
            {tab("signin", "Sign in")}
            {tab("signup", "Create account")}
          </div>
        )}
        <form onSubmit={submit} className="space-y-3">
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-zinc-300 px-3 py-2.5"
          />
          {mode !== "link" && (
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "Choose a password (6+ characters)" : "Password"}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2.5"
            />
          )}
          <button
            disabled={busy}
            className="w-full rounded-lg bg-blue-600 text-white px-4 py-2.5 font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Email me a sign-in link"}
          </button>
        </form>
        {notice && <p className="text-sm text-emerald-700 text-center">{notice}</p>}
        {error && <p className="text-sm text-red-600 text-center">{error}</p>}
        <p className="text-xs text-center text-zinc-500">
          {mode === "link" ? (
            <button type="button" className="underline" onClick={() => setMode("signin")}>
              Use a password instead
            </button>
          ) : (
            <button type="button" className="underline" onClick={() => setMode("link")}>
              Forgot password? Email me a sign-in link
            </button>
          )}
        </p>
      </div>
    </main>
  );
}
