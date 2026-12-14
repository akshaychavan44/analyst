"use client";

import { WEEKDAYS, type FileFormat, type Schedule } from "@/lib/reports/types";

export interface ReportSettings {
  title: string;
  schedule: Schedule;
  schedule_day: number;
  format: FileFormat;
  recipients: string[];
}

const input = "w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm bg-white";

export function parseEmails(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Title, schedule, file type and who gets the email. Used when saving and when editing a report. */
export function ReportSettingsForm({
  value,
  onChange,
  emailsText,
  onEmailsText,
}: {
  value: ReportSettings;
  onChange: (v: ReportSettings) => void;
  emailsText: string;
  onEmailsText: (s: string) => void;
}) {
  const set = (patch: Partial<ReportSettings>) => onChange({ ...value, ...patch });
  return (
    <div className="grid sm:grid-cols-2 gap-3 text-sm">
      <label className="sm:col-span-2 space-y-1">
        <span className="font-medium">Report name</span>
        <input className={input} value={value.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} />
      </label>

      <label className="space-y-1">
        <span className="font-medium">Email it to me</span>
        <select
          className={input}
          value={value.schedule}
          onChange={(e) => {
            const schedule = e.target.value as Schedule;
            set({ schedule, schedule_day: schedule === "weekly" ? 1 : schedule === "monthly" ? 1 : value.schedule_day });
          }}
        >
          <option value="none">Don&apos;t email (dashboard only)</option>
          <option value="daily">Every day</option>
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
        </select>
      </label>

      {value.schedule === "weekly" && (
        <label className="space-y-1">
          <span className="font-medium">On</span>
          <select className={input} value={value.schedule_day} onChange={(e) => set({ schedule_day: Number(e.target.value) })}>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </label>
      )}
      {value.schedule === "monthly" && (
        <label className="space-y-1">
          <span className="font-medium">On day</span>
          <select className={input} value={value.schedule_day} onChange={(e) => set({ schedule_day: Number(e.target.value) })}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      )}

      {value.schedule !== "none" && (
        <>
          <label className="space-y-1">
            <span className="font-medium">Attach as</span>
            <select className={input} value={value.format} onChange={(e) => set({ format: e.target.value as FileFormat })}>
              <option value="excel">Excel</option>
              <option value="pdf">PDF</option>
              <option value="both">Excel + PDF</option>
            </select>
          </label>
          <label className="sm:col-span-2 space-y-1">
            <span className="font-medium">Send to</span>
            <input
              className={input}
              value={emailsText}
              onChange={(e) => onEmailsText(e.target.value)}
              placeholder="name@company.com, boss@company.com"
            />
            <span className="text-xs text-zinc-500">
              Separate addresses with commas. Reports go out once a day at about 8 AM (India time).
            </span>
          </label>
        </>
      )}
    </div>
  );
}
