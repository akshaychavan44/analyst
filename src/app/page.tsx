import Link from "next/link";
import { ChartColumn, FileSpreadsheet, LayoutDashboard, Mail, Sparkles } from "lucide-react";

const FEATURES = [
  { Icon: FileSpreadsheet, title: "Upload & auto-clean", text: "Excel, CSV or Google Sheets, tidied up for you." },
  { Icon: Sparkles, title: "Ask in plain English", text: "Get a table, a chart and the SQL behind it." },
  { Icon: LayoutDashboard, title: "Live dashboard", text: "Save answers as reports that stay up to date." },
  { Icon: Mail, title: "Scheduled emails", text: "Daily, weekly or monthly Excel/PDF reports and alerts." },
];

export default function Home() {
  return (
    <main className="flex-1 bg-zinc-50 min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <span className="grid place-items-center size-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-md">
        <ChartColumn className="size-7" strokeWidth={2.5} />
      </span>
      <h1 className="mt-4 text-3xl sm:text-4xl font-semibold tracking-tight text-center">Analyst</h1>
      <p className="mt-2 text-zinc-600 text-center max-w-md">
        Your AI MIS analyst. Turn everyday Excel and Sheets work into answers, reports and dashboards.
      </p>
      <Link
        href="/workspace"
        className="mt-6 rounded-xl bg-indigo-600 text-white px-6 py-3 font-medium shadow-sm hover:bg-indigo-700"
      >
        Open Analyst
      </Link>
      <div className="mt-10 grid sm:grid-cols-2 gap-3 w-full max-w-2xl">
        {FEATURES.map(({ Icon, title, text }) => (
          <div key={title} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm flex gap-3">
            <span className="grid place-items-center size-9 shrink-0 rounded-lg bg-indigo-50 text-indigo-600">
              <Icon className="size-4.5" />
            </span>
            <div>
              <div className="font-medium text-sm">{title}</div>
              <div className="text-sm text-zinc-500">{text}</div>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
