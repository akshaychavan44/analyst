import { Suspense } from "react";
import Link from "next/link";
import { Clock, ShieldX, TriangleAlert } from "lucide-react";
import { BrandLogo } from "@/components/BrandMark";

/** Shown to a signed-in account that the admin has not approved (yet). */
async function PendingPageContent({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams;
  const rejected = s === "rejected";
  const error = s === "error";
  return (
    <main className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <div className="px-4 sm:px-6 h-16 flex items-center">
        <Link href="/" aria-label="AskSheet home"><BrandLogo /></Link>
      </div>
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 text-center space-y-4">
          <span className={`mx-auto grid place-items-center size-14 rounded-full ${rejected ? "bg-red-50 text-red-600" : "bg-indigo-50 text-indigo-600"}`}>
            {rejected ? <ShieldX className="size-6" /> : error ? <TriangleAlert className="size-6" /> : <Clock className="size-6" />}
          </span>
          <h1 className="text-3xl font-medium tracking-[-0.02em]">
            {rejected ? "Access not approved" : error ? "Can't check your access" : "Waiting for approval"}
          </h1>
          <p className="text-zinc-600">
            {rejected
              ? "The admin did not approve this account. If you think this is a mistake, contact the person who invited you."
              : error
                ? "Something went wrong while checking your account. Please try again in a minute."
                : "Your account has been created. The admin has been asked to approve it. You'll get an email as soon as it is approved."}
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            {!rejected && (
              <Link href="/workspace" className="rounded-xl btn-primary text-white font-medium px-5 py-2.5">
                Check again
              </Link>
            )}
            <form action="/auth/signout" method="post">
              <button className="w-full rounded-xl border border-zinc-200 bg-white font-medium px-5 py-2.5 hover:bg-zinc-50">Sign out</button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function PendingPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  return (
    <Suspense fallback={<main className="flex-1 bg-canvas min-h-dvh" />}>
      <PendingPageContent searchParams={searchParams} />
    </Suspense>
  );
}
