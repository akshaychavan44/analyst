"use client";

import { useEffect } from "react";
import { clearDevice, keepOnDevice } from "@/lib/data/session";

export const IDLE_MINUTES = 30;
const LAST_KEY = "analyst.lastActive";

/**
 * Only when "Keep my files on this device" is off in Settings (shared computers):
 * after 30 minutes with no taps, clicks, typing or scrolling, the files and answers kept on
 * this device are deleted and the in-browser database is stopped (freeing its memory).
 * Works across tabs and survives a phone putting the tab to sleep: the time of the last
 * activity is kept in sessionStorage (a timestamp only, never data) and checked on return.
 */
export function IdleGuard() {
  useEffect(() => {
    let cleared = false;
    const now = () => Date.now();
    const mark = () => {
      try {
        sessionStorage.setItem(LAST_KEY, String(now()));
      } catch {
        /* ignore */
      }
    };
    const last = () => {
      try {
        return Number(sessionStorage.getItem(LAST_KEY)) || now();
      } catch {
        return now();
      }
    };
    const check = async () => {
      if (cleared || keepOnDevice() || now() - last() < IDLE_MINUTES * 60_000) return;
      cleared = true;
      await clearDevice();
      mark();
      // The Ask page holds the tables on screen too, so reload it empty.
      if (window.location.pathname.startsWith("/workspace")) window.location.replace("/workspace?cleared=idle");
      else cleared = false;
    };

    check(); // the tab may have slept past the limit
    mark();
    let throttle = 0;
    const onActivity = () => {
      if (now() - throttle < 5000) return;
      throttle = now();
      mark();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check().then(() => !cleared && mark());
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(check, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, []);
  return null;
}
