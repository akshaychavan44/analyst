"use client";

import Link from "next/link";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChartColumn } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Mode = "signin" | "signup" | "link" | "reset";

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
      } else if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
        });
        if (error) throw error;
        setNotice(`If ${email} has an account, a reset link is on its way. Open it in this same browser.`);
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

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setNotice(null);
  }

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      onClick={() => switchMode(m)}
      className={`flex-1 rounded-full py-2 text-sm font-medium transition ${mode === m ? "bg-black text-white" : "text-zinc-600 hover:text-black"}`}
    >
      {label}
    </button>
  );

  return (
    <main className="relative flex-1 flex flex-col items-center justify-center gap-10 px-4 py-16 sm:p-8 bg-canvas min-h-dvh">
      <Corners />
      <Link href="/" className="absolute top-5 left-5 sm:top-8 sm:left-10 flex items-center gap-2.5 font-semibold tracking-[-0.02em] text-black">
        <span className="grid place-items-center size-8 rounded-[9px] bg-gradient-to-br from-indigo-500 to-blue-600 text-white">
          <ChartColumn className="size-4.5" strokeWidth={2.5} />
        </span>
        <span className="text-[22px]">AskSheet</span>
      </Link>
      <h1 className="display text-center text-[44px] sm:text-[72px] !leading-[0.95]">
        {mode === "signup" ? "Start" : "Welcome"}
        <br />
        <span className="bg-indigo-200 px-1.5 box-decoration-clone">{mode === "signup" ? "for free" : "back"}</span>
      </h1>
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 sm:p-8 space-y-5">
        <p className="text-sm text-zinc-500 text-center">Your AI MIS analyst</p>
        {(mode === "link" || mode === "reset") && (
          <p className="text-sm text-zinc-600 text-center">
            {mode === "reset"
              ? "Enter your email and we'll send you a link to set a new password."
              : "Enter your email and we'll send you a one-time sign-in link."}
          </p>
        )}
        {(mode === "signin" || mode === "signup") && (
          <div className="flex rounded-full bg-canvas p-1">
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
            className="w-full rounded-xl bg-canvas border border-transparent px-4 py-3 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10"
          />
          {(mode === "signin" || mode === "signup") && (
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "Choose a password (6+ characters)" : "Password"}
              className="w-full rounded-xl bg-canvas border border-transparent px-4 py-3 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10"
            />
          )}
          <button
            disabled={busy}
            className="w-full rounded-xl btn-primary text-white px-4 py-3 font-medium disabled:opacity-50"
          >
            {busy
              ? "Please wait…"
              : { signin: "Sign in", signup: "Create account", reset: "Send reset link", link: "Email me a sign-in link" }[mode]}
          </button>
        </form>
        {mode === "signin" && (
          <p className="text-sm text-right -mt-2">
            <button type="button" className="text-indigo-600 hover:underline" onClick={() => switchMode("reset")}>
              Forgot password?
            </button>
          </p>
        )}
        {notice && <p className="text-sm text-emerald-700 text-center">{notice}</p>}
        {error && <p className="text-sm text-red-600 text-center">{error}</p>}
        <p className="text-xs text-center text-zinc-500">
          {mode === "signin" || mode === "signup" ? (
            <button type="button" className="underline" onClick={() => switchMode("link")}>
              Sign in with an email link instead
            </button>
          ) : (
            <button type="button" className="underline" onClick={() => switchMode("signin")}>
              Back to sign in
            </button>
          )}
        </p>
      </div>
    </main>
  );
}

/** The four rounded corner marks from the landing page hero. */
function Corners() {
  const d = [
    "M0 11.111c0 .491.398.889.889.889H10a2 2 0 0 0 2-2V.889A.89.89 0 0 0 11.111 0C4.975 0 0 4.975 0 11.111",
    "M0 10a2 2 0 0 0 2 2h9.111c.491 0 .889-.398.889-.889C12 4.975 7.025 0 .889 0A.89.89 0 0 0 0 .889z",
    "M0 .889C0 7.025 4.975 12 11.111 12c.491 0 .889-.398.889-.889V2a2 2 0 0 0-2-2H.889A.89.89 0 0 0 0 .889",
    "M0 11.111c0 .491.398.889.889.889C7.025 12 12 7.025 12 .889A.89.89 0 0 0 11.111 0H2a2 2 0 0 0-2 2z",
  ];
  const pos = ["top-24 left-5 sm:left-10", "top-24 right-5 sm:right-10", "bottom-5 left-5 sm:left-10", "bottom-5 right-5 sm:right-10"];
  return (
    <>
      {d.map((path, i) => (
        <svg key={i} viewBox="0 0 12 12" aria-hidden="true" className={`absolute size-3 hidden sm:block ${pos[i]}`}>
          <path d={path} />
        </svg>
      ))}
    </>
  );
}
