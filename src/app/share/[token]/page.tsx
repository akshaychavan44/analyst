import type { Metadata } from "next";
import { Suspense } from "react";
import { SharedView } from "@/components/SharedView";

export const metadata: Metadata = {
  title: "Shared dashboard · AskSheet",
  description: "A view-only dashboard made with AskSheet.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** The view-only dashboard behind a share link. No account needed. */
export default function SharePage({ params }: PageProps<"/share/[token]">) {
  return <Suspense fallback={null}>{params.then(({ token }) => <SharedView token={token} />)}</Suspense>;
}
