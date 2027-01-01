"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Contact, FileSpreadsheet, LayoutDashboard, MessageSquareText, ShieldCheck, X } from "lucide-react";

/** Saved once someone finishes or skips the guide, so it only opens by itself the first time. */
const DONE_KEY = "asksheet-tour-done";
const START_EVENT = "asksheet-tour-start";
/** The open step, kept while moving between pages (each page has its own header). */
const STEP_KEY = "asksheet-tour-step";

type Step = {
  title: string;
  text: string;
  Icon: typeof FileSpreadsheet;
  page: string; // the page this step is about
  targets: string[]; // what to highlight, first one found wins
};

/** The signed-in app pages; the guide never shows on the landing or sign-in pages. */
const APP_PAGES = ["/workspace", "/dashboard", "/records", "/team", "/settings"];

const STEPS: Step[] = [
  {
    title: "Add your data",
    text: "Upload an Excel or CSV file, or paste a Google Sheet link. AskSheet tidies it up for you straight away.",
    Icon: FileSpreadsheet,
    page: "/workspace",
    targets: ['[data-tour="data"]'],
  },
  {
    title: "Check and clean",
    text: "Every file is cleaned for you: duplicates removed, spellings and wrong dates fixed. Press the shield next to a table to see each change, or download the clean Excel.",
    Icon: ShieldCheck,
    page: "/workspace",
    targets: ['[data-tour="check"]', '[data-tour="data"]'],
  },
  {
    title: "Ask in plain English",
    text: "Type a question like “Total sales by region this month”. You get a table, a chart and the SQL behind it.",
    Icon: MessageSquareText,
    page: "/workspace",
    targets: ['[data-tour="ask"]'],
  },
  {
    title: "Save and schedule",
    text: "Press “Save as report” on any answer. It shows up on your Dashboard, always on the latest data, and can be emailed daily, weekly or monthly.",
    Icon: LayoutDashboard,
    page: "/dashboard",
    targets: ['[data-tour="nav-dashboard"]'],
  },
  {
    title: "Records and Team",
    text: "Keep customer and employee lists in Records. In Team, choose who fixes which data, and track every problem until it is fixed.",
    Icon: Contact,
    page: "/team",
    targets: ['[data-tour="nav-records"]', '[data-tour="nav-team"]'],
  },
];

/** Opens the guide from anywhere, e.g. the help button in the header. */
export function startTour() {
  window.dispatchEvent(new Event(START_EVENT));
}

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

export function Tour() {
  const [step, setStep] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const router = useRouter();
  const pathname = usePathname() ?? "";

  const onApp = APP_PAGES.some((p) => pathname.startsWith(p));

  // The help button can open the guide at any time.
  useEffect(() => {
    const open = () => setStep(0);
    window.addEventListener(START_EVENT, open);
    return () => window.removeEventListener(START_EVENT, open);
  }, []);

  // On the app pages, open by itself for someone new, or carry on where the guide was.
  useEffect(() => {
    if (!onApp) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const saved = sessionStorage.getItem(STEP_KEY);
      if (saved !== null) {
        const resume = Math.min(STEPS.length - 1, Math.max(0, Number(saved) || 0));
        timer = setTimeout(() => setStep((s) => (s === null ? resume : s)), 0);
      } else if (!localStorage.getItem(DONE_KEY)) {
        timer = setTimeout(() => setStep((s) => (s === null ? 0 : s)), 600);
      }
    } catch {
      /* private mode: just don't auto-open */
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [onApp]);

  useEffect(() => {
    try {
      // Only saved here; cleared in finish(), so a page change can pick the step back up.
      if (step !== null) sessionStorage.setItem(STEP_KEY, String(step));
    } catch {
      /* ignore */
    }
  }, [step]);

  const finish = useCallback(() => {
    try {
      sessionStorage.removeItem(STEP_KEY);
      localStorage.setItem(DONE_KEY, "1");
    } catch {
      /* ignore */
    }
    setStep(null);
    setBox(null);
  }, []);

  // Go to the page the step is about.
  useEffect(() => {
    if (step === null) return;
    const want = STEPS[step].page;
    if (pathname !== want) router.push(want);
  }, [step, pathname, router]);

  // Find the thing to highlight and keep the ring on it while the page moves.
  useLayoutEffect(() => {
    if (step === null) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = STEPS[step].targets
          .flatMap((t) => Array.from(document.querySelectorAll(t)))
          .find(visible);
        setBox(el ? el.getBoundingClientRect() : null);
      });
    };
    measure();
    const poll = setInterval(measure, 400); // the page may still be loading after a step changes page
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(poll);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, pathname]);

  useEffect(() => {
    if (step === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") setStep((s) => (s === null ? s : Math.min(STEPS.length - 1, s + 1)));
      if (e.key === "ArrowLeft") setStep((s) => (s === null ? s : Math.max(0, s - 1)));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [step, finish]);

  if (step === null || !onApp) return null;
  const { title, text, Icon } = STEPS[step];
  const last = step === STEPS.length - 1;
  // Keep the note out of the way: below the highlight, or above it when the highlight is low on the screen.
  const lowTarget = box ? box.top + box.height / 2 > window.innerHeight / 2 : false;
  const pad = 8;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* Dim the page, with a hole around the highlighted part. */}
      {box ? (
        <div
          className="pointer-events-none fixed rounded-2xl ring-2 ring-indigo-500 transition-all duration-300 ease-out"
          style={{
            top: box.top - pad,
            left: box.left - pad,
            width: box.width + pad * 2,
            height: box.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(17, 17, 16, 0.55)",
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-[rgba(17,17,16,0.55)]" />
      )}
      <div className="fixed inset-0" onClick={finish} aria-hidden="true" />

      <div
        className={`fixed inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[380px] rounded-3xl bg-white p-6 shadow-[0_30px_60px_-20px_rgba(17,17,16,0.45)] ${
          lowTarget ? "top-20 sm:top-24" : "bottom-20 sm:bottom-8"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="grid place-items-center size-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white">
            <Icon className="size-5" />
          </span>
          <button onClick={finish} aria-label="Close the guide" className="grid place-items-center size-8 rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-black">
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-4 text-xs font-medium text-indigo-600">
          Step {step + 1} of {STEPS.length}
        </p>
        <h2 id="tour-title" className="mt-1 text-2xl font-medium tracking-[-0.02em] text-black">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-600">{text}</p>

        <div className="mt-5 flex items-center gap-1.5" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-6 bg-black" : i < step ? "w-1.5 bg-zinc-400" : "w-1.5 bg-zinc-200"}`} />
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between gap-2">
          <button onClick={finish} className="text-sm text-zinc-500 hover:text-black">
            Skip
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button
                onClick={() => setStep(step - 1)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-canvas px-4 py-2.5 text-sm font-medium hover:bg-zinc-100"
              >
                <ArrowLeft className="size-4" /> Back
              </button>
            )}
            <button
              onClick={() => (last ? finish() : setStep(step + 1))}
              className="inline-flex items-center gap-1.5 rounded-xl btn-primary px-4 py-2.5 text-sm font-medium text-white"
            >
              {last ? "Start using AskSheet" : "Next"} {!last && <ArrowRight className="size-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
