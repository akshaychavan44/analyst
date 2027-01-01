"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square } from "lucide-react";

/** The browser's own speech recognition (free, no AI request). Not in TypeScript's library yet. */
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type Maker = new () => Recognition;

const LANGUAGES = [
  { code: "en-IN", name: "English", hint: "Speak now, for example “total sales by region”" },
  { code: "hi-IN", name: "हिन्दी", hint: "बोलिए, जैसे “इस महीने की कुल बिक्री”" },
] as const;
type Language = (typeof LANGUAGES)[number]["code"];
const SAVED = "asksheet-voice-language";

const maker = (): Maker | undefined => {
  const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const never = () => () => {};

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site in your browser’s settings, then press the mic again.",
  "service-not-allowed": "Voice typing is switched off on this device. Turn on dictation in its settings, then press the mic again.",
  "audio-capture": "No microphone was found on this device.",
  "no-speech": "I didn’t hear anything. Press the mic and speak again.",
  network: "Voice typing needs the internet. Check your connection and try again.",
  "language-not-supported": "This browser can’t listen in that language. Try the other one.",
};

/**
 * Speak a question instead of typing it. The words land in the question box, so the person can read and correct them
 * before asking. `show` gets the words heard so far; `bar` is where the "Listening" strip goes.
 */
export function useVoice(show: (text: string) => void) {
  const supported = useSyncExternalStore(never, () => Boolean(maker()), () => false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>("en-IN");
  const current = useRef<Recognition | null>(null);

  useEffect(() => () => current.current?.abort(), []);

  function listen(lang: Language) {
    const Speech = maker();
    if (!Speech) return;
    // An older session may still send its last words: it is no longer listened to.
    const old = current.current;
    if (old) {
      old.onresult = old.onerror = old.onend = null;
      old.abort();
    }
    const r = new Speech();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = Array.from(e.results, (x) => x[0].transcript.trim()).join(" ").trim();
      if (text) show(text);
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setProblem(PROBLEMS[e.error] ?? "Voice typing stopped. Press the mic to try again.");
    };
    r.onend = () => {
      if (current.current === r) current.current = null;
      setListening(false);
    };
    current.current = r;
    setLanguage(lang);
    setProblem(null);
    try {
      r.start();
      setListening(true);
    } catch {
      current.current = null;
      setListening(false);
      setProblem("Voice typing could not start. Press the mic to try again.");
    }
  }

  function choose(lang: Language) {
    try {
      localStorage.setItem(SAVED, lang);
    } catch {
      /* private mode: the choice lasts until the page closes */
    }
    listen(lang);
  }

  function toggle() {
    if (listening) return current.current?.stop();
    let lang = language;
    try {
      if (localStorage.getItem(SAVED) === "hi-IN") lang = "hi-IN";
    } catch {
      /* private mode */
    }
    listen(lang);
  }

  return { supported, listening, problem, language, toggle, choose, stop: () => current.current?.abort(), clear: () => setProblem(null) };
}

type Voice = ReturnType<typeof useVoice>;

export function VoiceButton({ voice, disabled }: { voice: Voice; disabled: boolean }) {
  if (!voice.supported) return null;
  return (
    <button
      type="button"
      onClick={voice.toggle}
      disabled={disabled}
      aria-pressed={voice.listening}
      aria-label={voice.listening ? "Stop listening" : "Ask by voice"}
      title={voice.listening ? "Stop listening" : "Ask by voice"}
      className={`grid place-items-center size-10 shrink-0 rounded-xl disabled:text-zinc-300 ${voice.listening ? "bg-red-600 text-white" : "text-zinc-500 hover:bg-zinc-100"}`}
    >
      {voice.listening ? <Square className="size-4 fill-current" /> : <Mic className="size-5" />}
    </button>
  );
}

/** Above the question box while listening: the language, and what to do. */
export function VoiceBar({ voice }: { voice: Voice }) {
  if (!voice.listening && !voice.problem) return null;
  return (
    <div role="status" className="max-w-3xl mx-auto mb-2 flex flex-wrap items-center gap-2 rounded-2xl bg-white p-2 pl-3.5 text-sm shadow-lg shadow-zinc-200/60">
      {voice.listening ? (
        <>
          <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-red-600" />
          <span className="min-w-0 flex-1 basis-40 text-zinc-600">{LANGUAGES.find((l) => l.code === voice.language)!.hint}</span>
        </>
      ) : (
        <span className="min-w-0 flex-1 basis-40 text-amber-800">{voice.problem}</span>
      )}
      <span className="flex gap-1">
        {LANGUAGES.map((l) => (
          <button
            key={l.code}
            type="button"
            lang={l.code}
            aria-pressed={voice.language === l.code}
            onClick={() => voice.choose(l.code)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${voice.language === l.code ? "bg-black text-white" : "bg-zinc-100 text-zinc-700"}`}
          >
            {l.name}
          </button>
        ))}
      </span>
    </div>
  );
}
