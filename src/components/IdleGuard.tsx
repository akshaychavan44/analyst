"use client";

import { useEffect } from "react";
import { clearUnlessKept } from "@/lib/data/cloud";
import { keepOnDevice } from "@/lib/data/session";

export const IDLE_MINUTES = 30;
const LAST_KEY = "analyst.lastActive";

/**
 * Only when "Keep my files on this device" is off in Settings (shared computers):
 * after 30 minutes with no taps, clicks, typing or scrolling, this device is
 * cleared and the person is signed out, so nobody else can open their cloud files either.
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
      await clearUnlessKept();
      mark();
      const form = document.createElement("form");
      form.method = "post";
      form.action = "/auth/signout";
      document.body.append(form);
      form.submit();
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
