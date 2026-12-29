import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";

/**
 * The one place that picks the AI model. Uses Google Gemini's free tier.
 * GEMINI_MODEL (optional) is tried first; the rest are fallbacks in case Google
 * retires a model, which happens without warning. To switch provider later,
 * change only this file.
 */
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3-flash-preview"];

export function modelCandidates(): string[] {
  const preferred = process.env.GEMINI_MODEL?.trim();
  return [...new Set([preferred, ...FALLBACK_MODELS].filter(Boolean) as string[])];
}

export function getModel(name: string): LanguageModel {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) throw new Error("MISSING_AI_KEY");
  return createGoogleGenerativeAI({ apiKey })(name);
}

/** True when the error means "this model doesn't exist / isn't available", so the next one should be tried. */
export function isModelUnavailable(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string };
  return e?.statusCode === 404 || /no longer available|not found|is not supported|unknown model/i.test(e?.message ?? "");
}

/** Runs one AI call, moving to the next model only when Google says a model isn't available. Throws the last error. */
export async function withAvailableModel<T>(call: (model: LanguageModel) => Promise<T>): Promise<T> {
  let lastError: unknown = null;
  for (const name of modelCandidates()) {
    try {
      return await call(getModel(name));
    } catch (err) {
      lastError = err;
      if (!isModelUnavailable(err)) break;
      console.warn(`model ${name} unavailable, trying next`, (err as Error).message);
    }
  }
  throw lastError;
}
