/**
 * The result shown on the public proof page (/proof): the real test, run on the live app with the real Gemini.
 * Only change it after a finished test, and copy the numbers from that test (the admin page /accuracy, or the
 * "[accuracy]" lines in the Vercel log).
 */
export const TESTED_ON = "1 January 2027";
/** Right in the end, out of 100. */
export const RIGHT = 100;
/** Right the first time they were asked. */
export const FIRST_TRY = 96;
/** Wrong the first time, then asked again after an update and right. */
export const AGAIN = [
  { id: 32, was: "It gave January, February and March separately, not one total." },
  { id: 69, was: "It gave the target of each region, not one total." },
  { id: 79, was: "It gave the sales of both months, but not the difference." },
  { id: 95, was: "It counted only delivered orders, which the question didn’t ask for." },
];
