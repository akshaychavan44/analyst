import { isIdColumn, isPhoneColumn } from "@/lib/data/quality";
import type { Cell, ColumnInfo } from "@/lib/data/types";

function format(v: Cell, column: string): string {
  if (v === null) return "";
  // 9000000001, not 9,000,000,001: phone numbers and IDs are codes, not amounts.
  if (isPhoneColumn(column) || isIdColumn(column)) return String(v);
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return String(v);
}

export function DataTable({
  columns,
  rows,
  limit = 200,
}: {
  columns: ColumnInfo[];
  rows: Record<string, Cell>[];
  limit?: number;
}) {
  const shown = rows.slice(0, limit);
  return (
    <div className="overflow-auto max-h-[420px] border border-zinc-200 rounded-lg">
      <table className="min-w-full text-sm">
        <thead className="bg-zinc-50 sticky top-0">
          <tr>
            {columns.map((c) => (
              <th key={c.name} className="text-left font-semibold px-3 py-2 whitespace-nowrap border-b border-zinc-200">
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i} className="odd:bg-white even:bg-zinc-50/50">
              {columns.map((c) => (
                <td
                  key={c.name}
                  className={`px-3 py-1.5 whitespace-nowrap border-b border-zinc-100 ${typeof r[c.name] === "number" ? "text-right tabular-nums" : ""}`}
                >
                  {format(r[c.name], c.name)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <p className="text-xs text-zinc-500 px-3 py-2">
          Showing first {limit} of {rows.length.toLocaleString()} rows. Download to get all rows.
        </p>
      )}
    </div>
  );
}
