import { Suspense } from "react";
import Link from "next/link";
import { CircleCheck, ShieldX, TriangleAlert, UserCheck } from "lucide-react";
import { BrandLogo } from "@/components/BrandMark";
import { accountEmail, isUuid, verifySignature } from "@/lib/server/access";

/**
 * Opened from the "someone wants an account" email. Shows who it is and asks the admin to confirm,
 * so that email scanners opening the link can't approve anyone by themselves.
 */
async function AccessPageContent({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { u, a, t, done, e } = await searchParams;

  let body: React.ReactNode;
  if (done) {
    const ok = done === "approved" || done === "rejected";
    body = (
      <>
        <Icon tone={done === "approved" ? "good" : ok ? "bad" : "warn"}>
          {done === "approved" ? <CircleCheck className="size-6" /> : ok ? <ShieldX className="size-6" /> : <TriangleAlert className="size-6" />}
        </Icon>
        <h1 className="text-3xl font-medium tracking-[-0.02em]">
          {done === "approved" ? "Approved" : done === "rejected" ? "Rejected" : "Link not valid"}
        </h1>
        <p className="text-zinc-600">
          {done === "approved"
            ? `${e ?? "This person"} can now use AskSheet. We've emailed them to say so.`
            : done === "rejected"
              ? `${e ?? "This person"} can't use AskSheet.`
              : "This link is broken or the account no longer exists."}
        </p>
        <p className="text-sm text-zinc-500">You can change this any time in Settings → Who can use AskSheet.</p>
      </>
    );
  } else {
    const valid = isUuid(u) && (a === "approve" || a === "reject") && verifySignature(`${u}:${a}`, t);
    const account = valid ? await accountEmail(u!).catch(() => null) : null;
    if (!valid || !account) {
      body = (
        <>
          <Icon tone="warn"><TriangleAlert className="size-6" /></Icon>
          <h1 className="text-3xl font-medium tracking-[-0.02em]">Link not valid</h1>
          <p className="text-zinc-600">This link is broken or the account no longer exists.</p>
        </>
      );
    } else {
      const approve = a === "approve";
      body = (
        <>
          <Icon tone={approve ? "good" : "bad"}>{approve ? <UserCheck className="size-6" /> : <ShieldX className="size-6" />}</Icon>
          <h1 className="text-3xl font-medium tracking-[-0.02em]">{approve ? "Approve this account?" : "Reject this account?"}</h1>
          <p className="text-zinc-600">
            <b className="text-black break-all">{account.email ?? "(no email)"}</b>
            <br />
            Right now: {account.status === "pending" ? "waiting for approval" : account.status}
          </p>
          <form action="/api/access/decide" method="post" className="pt-2">
            <input type="hidden" name="u" value={u} />
            <input type="hidden" name="a" value={a} />
            <input type="hidden" name="t" value={t} />
            <button className={`w-full rounded-xl text-white font-medium px-5 py-3 ${approve ? "btn-primary" : "bg-red-600 hover:bg-red-700"}`}>
              {approve ? "Yes, approve" : "Yes, reject"}
            </button>
          </form>
        </>
      );
    }
  }

  return (
    <main className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <div className="px-4 sm:px-6 h-16 flex items-center">
        <Link href="/" aria-label="AskSheet home"><BrandLogo /></Link>
      </div>
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 text-center space-y-4">{body}</div>
      </div>
    </main>
  );
}

function Icon({ tone, children }: { tone: "good" | "bad" | "warn"; children: React.ReactNode }) {
  const c = tone === "good" ? "bg-emerald-50 text-emerald-600" : tone === "bad" ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600";
  return <span className={`mx-auto grid place-items-center size-14 rounded-full ${c}`}>{children}</span>;
}

export default function AccessPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return (
    <Suspense fallback={<main className="flex-1 bg-canvas min-h-dvh" />}>
      <AccessPageContent searchParams={searchParams} />
    </Suspense>
  );
}
