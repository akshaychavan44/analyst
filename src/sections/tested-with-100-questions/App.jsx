"use client";
import { AGAIN, FIRST_TRY, RIGHT } from "@/lib/accuracy/result";

/** A short band that leads to the public proof page (/proof). */
export default function App() {
  return (
    <section aria-label="Tested with 100 questions" className="bg-[#f3f3f0] px-4 md:px-[60px]">
      <div className="mx-auto max-w-[1200px] rounded-[20px] md:rounded-[32px] bg-white p-6 md:p-12 flex flex-col md:flex-row md:items-center gap-6 md:gap-12">
        <p className="text-[56px] md:text-[88px] leading-none font-medium tracking-[-0.04em] text-black whitespace-nowrap">
          {RIGHT}
          <span className="text-[#3d44e3]">/100</span>
        </p>
        <div className="flex-1 min-w-0">
          <h2 className="text-2xl md:text-[32px] leading-tight font-medium tracking-[-0.02em] text-black">Tested with 100 questions</h2>
          <p className="mt-2 text-[15px] md:text-base text-zinc-600 max-w-xl">
            We asked AskSheet 100 questions about a sample file and compared every answer with the correct one. {FIRST_TRY} were right the first
            time, and the other {AGAIN.length} after an update.
          </p>
        </div>
        <a
          href="/proof"
          className="inline-flex self-start md:self-auto h-10 md:h-12 items-center rounded-lg md:rounded-xl bg-black px-4 md:px-6 text-sm md:text-base font-medium text-white whitespace-nowrap hover:bg-[#261e82] transition-colors duration-500"
        >
          See the proof
        </a>
      </div>
    </section>
  );
}
