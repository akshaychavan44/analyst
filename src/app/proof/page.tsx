import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, Download, FlaskConical, ListChecks, RotateCcw } from "lucide-react";
import { BrandLogo } from "@/components/BrandMark";
import { Notice, PageHeader, Panel, Stat } from "@/components/ui";
import { expectText, QUESTIONS } from "@/lib/accuracy/match";
import { AGAIN, FIRST_TRY, RIGHT, TESTED_ON } from "@/lib/accuracy/result";

export const metadata: Metadata = {
  title: "Tested with 100 questions · AskSheet",
  description: `AskSheet was asked ${QUESTIONS.length} questions and every answer was compared with the correct one: ${RIGHT} right.`,
};

const TOPICS = [...new Set(QUESTIONS.map((q) => q.topic))];
const again = new Set(AGAIN.map((a) => a.id));
const button = "inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium";

/** Public: the 100 test questions, their right answers and how AskSheet did. No account needed. */
export default function ProofPage() {
  return (
    <div className="flex-1 flex flex-col bg-canvas min-h-dvh">
      <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/" aria-label="AskSheet home page">
          <BrandLogo />
        </Link>
        <Link href="/workspace" className={`${button} btn-primary text-white`}>
          Open AskSheet
        </Link>
      </header>
      <main className="w-full max-w-5xl mx-auto px-4 pt-4 pb-16 sm:py-10 space-y-6">
        <PageHeader
          title={`Tested with ${QUESTIONS.length} questions`}
          subtitle={`We asked AskSheet ${QUESTIONS.length} questions about a sample business file and compared every answer with the correct one.`}
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          <Stat label="Questions asked" value={QUESTIONS.length} />
          <Stat label="Right answers" value={RIGHT} tone="good" />
          <Stat label="Right the first time" value={FIRST_TRY} />
          <Stat label="Tested on" value={<span className="text-xl sm:text-2xl">{TESTED_ON}</span>} />
        </div>

        <div className="grid gap-6 lg:grid-cols-2 items-start">
          <Panel icon={<FlaskConical className="size-4" />} title="How we tested" bodyClassName="space-y-3 text-sm text-zinc-700">
            <ol className="list-decimal pl-5 space-y-2">
              <li>We worked out the correct answers separately, without AskSheet’s AI.</li>
              <li>The live app answered each question with its real AI, the same way it answers yours.</li>
              <li>A program compared every number and name with the correct answer.</li>
            </ol>
            <p>You can try any question yourself: download the sample file, add it in AskSheet and ask.</p>
            <a href="/demo/AskSheet_Demo.xlsx" download className={`${button} bg-canvas hover:bg-zinc-100 text-zinc-900`}>
              <Download className="size-4" /> Sample file (Excel)
            </a>
          </Panel>

          <Panel icon={<RotateCcw className="size-4" />} title={`The ${AGAIN.length} that needed a second try`} bodyClassName="space-y-3 text-sm">
            <p className="text-zinc-700">These were wrong the first time. We asked them again after an update, and all {AGAIN.length} were right.</p>
            <ul className="divide-y divide-zinc-100">
              {AGAIN.map((a) => (
                <li key={a.id} className="py-2.5 last:pb-0">
                  <p className="font-medium break-words">
                    {a.id}. {QUESTIONS.find((q) => q.id === a.id)?.question}
                  </p>
                  <p className="text-zinc-600">{a.was}</p>
                </li>
              ))}
            </ul>
          </Panel>
        </div>

        <Notice>
          This is the result for the sample file. An AI can still make a mistake on another file, so look at the label on each answer
          (“Checked ✓” or “Please verify ⚠”) and check important numbers before you share them.
        </Notice>

        <Panel icon={<ListChecks className="size-4" />} title={`All ${QUESTIONS.length} questions and their correct answers`} bodyClassName="space-y-8">
          {TOPICS.map((topic) => (
            <section key={topic} aria-label={topic}>
              <h3 className="text-[13px] font-medium text-zinc-500">{topic}</h3>
              <ul className="mt-1 divide-y divide-zinc-100">
                {QUESTIONS.filter((q) => q.topic === topic).map((q) => (
                  <li key={q.id} className="flex gap-3 py-3 text-sm">
                    <CircleCheck className="size-5 shrink-0 text-emerald-600" aria-label="Right" />
                    <div className="min-w-0 flex-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                      <p className="font-medium break-words">
                        {q.id}. {q.question}
                      </p>
                      <p className="text-zinc-600 break-words">
                        {expectText(q.expect)}
                        {again.has(q.id) && <span className="block text-xs text-zinc-500">Right on the second try</span>}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Panel>
      </main>
    </div>
  );
}
