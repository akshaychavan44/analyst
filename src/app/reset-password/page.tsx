"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/** Opened from the password-reset email (after /auth/callback signs the user in). */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    const { error } = await createClient().auth.updateUser({ password });
    if (error) {
      setError(
        /session/i.test(error.message)
          ? "This reset link has expired or was opened in a different browser. Please request a new one."
          : error.message,
      );
      setBusy(false);
      return;
    }
    router.replace("/workspace");
  }

  return (
    <main className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 p-8 shadow-sm space-y-5">
        <h1 className="text-2xl font-bold text-center">Set a new password</h1>
        <form onSubmit={save} className="space-y-3">
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="New password (6+ characters)"
            className="w-full rounded-lg border border-zinc-300 px-3 py-2.5"
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Type it again"
            className="w-full rounded-lg border border-zinc-300 px-3 py-2.5"
          />
          <button
            disabled={busy}
            className="w-full rounded-lg bg-blue-600 text-white px-4 py-2.5 font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save new password"}
          </button>
        </form>
        {error && (
          <p className="text-sm text-red-600 text-center">
            {error}{" "}
            <a href="/login" className="underline">
              Back to sign in
            </a>
          </p>
        )}
      </div>
    </main>
  );
}
