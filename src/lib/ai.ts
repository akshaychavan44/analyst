import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";

/**
 * The one place that picks the AI model. Uses Google Gemini's free tier by
 * default. To switch provider later, change only this file.
 */
export function getModel(): LanguageModel {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) throw new Error("MISSING_AI_KEY");
  const google = createGoogleGenerativeAI({ apiKey });
  return google(process.env.GEMINI_MODEL || "gemini-2.5-flash");
}
