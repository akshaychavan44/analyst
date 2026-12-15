/**
 * Customer / employee records (a small CRM). A list (e.g. "Customers") has its own fields;
 * every record is checked against them before it is saved, in the browser and again on the server.
 */

export type FieldType = "text" | "number" | "date" | "email" | "phone" | "choice";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** No two records may have the same value (e.g. customer ID). */
  unique?: boolean;
  /** Allowed values for "choice". */
  options?: string[];
}

export interface RecordList {
  id: string;
  name: string;
  kind: "customers" | "employees" | "other";
  fields: FieldDef[];
  count?: number;
  created_at?: string;
}

export type RecordValue = string | number | null;
export type RecordData = Record<string, RecordValue>;

export interface RecordRow {
  id: string;
  data: RecordData;
  updated_at: string;
}

export const TEMPLATES: Record<"customers" | "employees", { name: string; fields: FieldDef[] }> = {
  customers: {
    name: "Customers",
    fields: [
      { key: "customer_id", label: "Customer ID", type: "text", required: true, unique: true },
      { key: "name", label: "Name", type: "text", required: true },
      { key: "phone", label: "Phone", type: "phone" },
      { key: "email", label: "Email", type: "email" },
      { key: "city", label: "City", type: "text" },
      { key: "segment", label: "Segment", type: "choice", options: ["Retail", "Corporate", "Dealer", "Other"] },
      { key: "status", label: "Status", type: "choice", options: ["Active", "Inactive", "Lead"] },
      { key: "joined_on", label: "Customer since", type: "date" },
      { key: "notes", label: "Notes", type: "text" },
    ],
  },
  employees: {
    name: "Employees",
    fields: [
      { key: "emp_id", label: "Employee ID", type: "text", required: true, unique: true },
      { key: "name", label: "Name", type: "text", required: true },
      { key: "department", label: "Department", type: "text" },
      { key: "designation", label: "Designation", type: "text" },
      { key: "manager", label: "Reports to", type: "text" },
      { key: "phone", label: "Phone", type: "phone" },
      { key: "email", label: "Email", type: "email" },
      { key: "date_of_joining", label: "Date of joining", type: "date" },
      { key: "status", label: "Status", type: "choice", options: ["Active", "On notice", "Left"] },
    ],
  },
};

export const toKey = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1") || "field";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Turns 05/03/2025, 5-3-25, 2025-03-05, 5 Mar 2025 or an Excel serial number into 2025-03-05 (Indian day-first order). */
export function normalizeDate(v: string | number): string | null {
  if (typeof v === "number" || /^\d{5}(\.\d+)?$/.test(String(v))) {
    const n = Number(v);
    if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);
    return null;
  }
  const s = v.trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (m > 12 && d <= 12) [d, m] = [m, d];
  } else if ((match = s.match(/^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-,]+(\d{2,4})$/i))) {
    [d, m, y] = [Number(match[1]), MONTHS.indexOf(match[2].toLowerCase()) + 1, Number(match[3])];
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (!m || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** Keeps the last 10 digits of an Indian mobile (drops +91 / 0 / spaces / dashes). */
export function normalizePhone(v: string | number): string | null {
  const digits = String(v).replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  if (ten.length === 10) return ten;
  // Landlines and foreign numbers: accept 6–15 digits as typed.
  return digits.length >= 6 && digits.length <= 15 ? String(v).trim() : null;
}

/**
 * Checks and tidies one record. Returns the cleaned record and a list of plain-English problems.
 * Uniqueness against other records is checked separately (it needs the other records).
 */
export function validateRecord(fields: FieldDef[], input: Record<string, unknown>): { data: RecordData; errors: string[] } {
  const data: RecordData = {};
  const errors: string[] = [];
  for (const f of fields) {
    const raw = input[f.key];
    const blank = raw === null || raw === undefined || String(raw).trim() === "";
    if (blank) {
      data[f.key] = null;
      if (f.required) errors.push(`${f.label} is required`);
      continue;
    }
    const text = String(raw).trim();
    switch (f.type) {
      case "number": {
        const n = Number(text.replace(/[₹,\s]/g, ""));
        if (Number.isFinite(n)) data[f.key] = n;
        else errors.push(`${f.label} must be a number (got “${text}”)`);
        break;
      }
      case "date": {
        const d = normalizeDate(typeof raw === "number" ? raw : text);
        if (d) data[f.key] = d;
        else errors.push(`${f.label} is not a valid date (got “${text}”)`);
        break;
      }
      case "email":
        if (EMAIL_RE.test(text)) data[f.key] = text.toLowerCase();
        else errors.push(`${f.label} is not a valid email (got “${text}”)`);
        break;
      case "phone": {
        const p = normalizePhone(typeof raw === "number" ? raw : text);
        if (p) data[f.key] = p;
        else errors.push(`${f.label} is not a valid phone number (got “${text}”)`);
        break;
      }
      case "choice": {
        const hit = f.options?.find((o) => o.toLowerCase() === text.toLowerCase());
        if (hit) data[f.key] = hit;
        else errors.push(`${f.label} must be one of ${f.options?.join(", ")} (got “${text}”)`);
        break;
      }
      default:
        data[f.key] = text.replace(/\s+/g, " ");
    }
  }
  return { data, errors };
}

/** The value used to spot duplicates in a unique field (case and spaces don't matter). */
export const uniqueValue = (v: RecordValue) => (v === null ? null : String(v).trim().toLowerCase());

/** Matches spreadsheet column names to a list's fields ("Mobile No." → phone, "Emp Code" → emp_id). */
export function guessMapping(fields: FieldDef[], headers: string[]): Record<string, string | null> {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const SYN: Record<string, string[]> = {
    phone: ["mobile", "mobileno", "contact", "contactno", "phoneno", "cell", "whatsapp"],
    email: ["emailid", "mail", "mailid"],
    emp_id: ["empid", "empcode", "employeeid", "employeecode", "staffid"],
    customer_id: ["custid", "customercode", "custcode", "clientid", "id"],
    name: ["fullname", "customername", "employeename", "empname", "clientname"],
    date_of_joining: ["doj", "joiningdate", "joinedon", "dateofjoin"],
    designation: ["role", "title", "position"],
    department: ["dept", "team"],
    manager: ["reportsto", "reportingmanager"],
  };
  const out: Record<string, string | null> = {};
  const used = new Set<string>();
  for (const f of fields) {
    const want = [n(f.key), n(f.label), ...(SYN[f.key] ?? [])];
    const h = headers.find((x) => !used.has(x) && want.includes(n(x)));
    out[f.key] = h ?? null;
    if (h) used.add(h);
  }
  return out;
}
