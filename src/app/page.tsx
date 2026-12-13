import Link from "next/link";

export default function Home() {
  return (
    <main className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-6">
      <h1 className="text-4xl font-bold">📊 Analyst</h1>
      <p className="text-lg text-zinc-600 max-w-xl">
        Your AI MIS analyst. Upload Excel or link a Google Sheet, let it clean the data, then ask questions in plain
        English and get a table, a chart and an Excel report.
      </p>
      <Link href="/workspace" className="rounded-lg bg-blue-600 text-white px-6 py-3 font-medium hover:bg-blue-700">
        Open workspace
      </Link>
    </main>
  );
}
