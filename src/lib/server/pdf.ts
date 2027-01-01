import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ChartSpec, Cell, QueryResult } from "@/lib/data/types";

const COLORS = [
  rgb(0.15, 0.39, 0.92),
  rgb(0.09, 0.64, 0.29),
  rgb(0.92, 0.35, 0.05),
  rgb(0.58, 0.2, 0.92),
  rgb(0.03, 0.57, 0.7),
  rgb(0.86, 0.15, 0.15),
];
const GREY = rgb(0.45, 0.45, 0.48);
const LINE = rgb(0.85, 0.85, 0.87);

/** The built-in PDF fonts only know basic Latin letters, so swap the rest. */
function safe(text: string): string {
  return text
    .replace(/₹/g, "Rs.")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

/** False for text in another script, such as an explanation in Hindi: it is left out rather than printed as "????". */
const printable = (text: string) => (text.match(/[^\x00-\u024F\u2000-\u20CF]/g)?.length ?? 0) < text.length / 5;

function cellText(v: Cell): string {
  if (v === null) return "";
  if (typeof v === "number") return v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return String(v);
}

function fit(text: string, font: PDFFont, size: number, width: number): string {
  let t = safe(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
  return `${t}...`;
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of safe(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function drawChart(page: PDFPage, font: PDFFont, spec: ChartSpec, result: QueryResult, x: number, y: number, w: number, h: number) {
  if (!spec.x || !spec.y.length) return;
  const rows = result.rows.slice(0, 40);
  const series = spec.y.slice(0, 3);
  const values = rows.flatMap((r) => series.map((s) => (typeof r[s] === "number" ? (r[s] as number) : 0)));
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  if (max === min) return;
  const left = x + 50;
  const bottom = y + 24;
  const plotW = w - 60;
  const plotH = h - 40;
  const scale = (v: number) => bottom + ((v - min) / (max - min)) * plotH;

  page.drawLine({ start: { x: left, y: scale(0) }, end: { x: left + plotW, y: scale(0) }, color: GREY, thickness: 0.5 });
  for (const v of [min, max]) {
    page.drawText(fit(cellText(v), font, 7, 46), { x: x, y: scale(v) - 3, size: 7, font, color: GREY });
  }

  const step = plotW / rows.length;
  const labelEvery = Math.ceil(rows.length / 12);
  rows.forEach((r, i) => {
    if (i % labelEvery === 0) {
      page.drawText(fit(cellText(r[spec.x!]), font, 6.5, step * labelEvery - 2), { x: left + i * step + 1, y: y + 10, size: 6.5, font, color: GREY });
    }
  });

  if (spec.type === "line") {
    series.forEach((s, si) => {
      let prev: { x: number; y: number } | null = null;
      rows.forEach((r, i) => {
        const v = typeof r[s] === "number" ? (r[s] as number) : null;
        if (v === null) return;
        const pt = { x: left + i * step + step / 2, y: scale(v) };
        if (prev) page.drawLine({ start: prev, end: pt, color: COLORS[si % COLORS.length], thickness: 1.5 });
        prev = pt;
      });
    });
  } else {
    const barW = (step * 0.8) / series.length;
    rows.forEach((r, i) => {
      series.forEach((s, si) => {
        const v = typeof r[s] === "number" ? (r[s] as number) : 0;
        const y0 = scale(0);
        const y1 = scale(v);
        page.drawRectangle({
          x: left + i * step + step * 0.1 + si * barW,
          y: Math.min(y0, y1),
          width: Math.max(barW - 1, 0.5),
          height: Math.abs(y1 - y0),
          color: COLORS[si % COLORS.length],
        });
      });
    });
  }
  // Legend
  series.forEach((s, si) => {
    const lx = left + si * 120;
    page.drawRectangle({ x: lx, y: y + h - 8, width: 8, height: 8, color: COLORS[si % COLORS.length] });
    page.drawText(fit(s, font, 8, 105), { x: lx + 11, y: y + h - 7, size: 8, font, color: GREY });
  });
}

/** Makes a simple, printable PDF: title, summary, chart and the result table. */
export async function buildPdf(
  result: QueryResult,
  info: { title: string; explanation?: string; question?: string; chart?: ChartSpec; note?: string; notes?: string },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(info.title));
  pdf.setCreator("AskSheet");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const cols = result.columns.map((c) => c.name);
  const landscape = cols.length > 5;
  const [W, H] = landscape ? [842, 595] : [595, 842];
  const M = 36;
  let page = pdf.addPage([W, H]);
  let y = H - M;

  page.drawText(fit(info.title, bold, 18, W - 2 * M), { x: M, y: y - 18, size: 18, font: bold });
  y -= 30;
  const stamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  page.drawText(safe(`Created ${stamp} by AskSheet`), { x: M, y: y - 9, size: 9, font, color: GREY });
  y -= 18;
  for (const text of ([info.explanation, info.note].filter(Boolean) as string[]).filter(printable)) {
    for (const line of wrap(text, font, 10, W - 2 * M)) {
      page.drawText(line, { x: M, y: y - 10, size: 10, font });
      y -= 14;
    }
  }
  const notes = info.notes?.trim().split(/\n+/).filter(printable) ?? [];
  if (notes.some(Boolean)) {
    y -= 4;
    page.drawText("About this report", { x: M, y: y - 9, size: 9, font: bold, color: GREY });
    y -= 13;
    const lines = notes
      .flatMap((p) => wrap(p, font, 9, W - 2 * M))
      .slice(0, 12);
    for (const line of lines) {
      page.drawText(line, { x: M, y: y - 9, size: 9, font, color: GREY });
      y -= 12;
    }
  }
  y -= 8;

  if (info.chart && info.chart.type !== "none" && result.rows.length >= 2) {
    const h = 190;
    drawChart(page, font, info.chart.type === "pie" ? { ...info.chart, type: "bar" } : info.chart, result, M, y - h, W - 2 * M, h);
    y -= h + 16;
  }

  // Table
  const size = 8;
  const rowH = 13;
  const tableW = W - 2 * M;
  const sample = result.rows.slice(0, 50);
  const weights = cols.map((c) =>
    Math.min(30, Math.max(c.length, ...sample.map((r) => cellText(r[c]).length), 4)),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / total) * tableW);
  const numeric = cols.map((c) => sample.some((r) => typeof r[c] === "number"));

  const header = () => {
    page.drawRectangle({ x: M, y: y - rowH, width: tableW, height: rowH, color: rgb(0.95, 0.95, 0.96) });
    let x = M;
    cols.forEach((c, i) => {
      page.drawText(fit(c, bold, size, widths[i] - 6), { x: x + 3, y: y - rowH + 4, size, font: bold });
      x += widths[i];
    });
    y -= rowH;
  };
  header();
  const maxRows = 1000;
  for (const r of result.rows.slice(0, maxRows)) {
    if (y - rowH < M) {
      page = pdf.addPage([W, H]);
      y = H - M;
      header();
    }
    let x = M;
    cols.forEach((c, i) => {
      const t = fit(cellText(r[c]), font, size, widths[i] - 6);
      const tx = numeric[i] ? x + widths[i] - 3 - font.widthOfTextAtSize(t, size) : x + 3;
      page.drawText(t, { x: tx, y: y - rowH + 4, size, font });
      x += widths[i];
    });
    page.drawLine({ start: { x: M, y: y - rowH }, end: { x: M + tableW, y: y - rowH }, color: LINE, thickness: 0.5 });
    y -= rowH;
  }
  if (result.rows.length > maxRows) {
    if (y - 20 < M) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
    page.drawText(`Showing the first ${maxRows} of ${result.rows.length} rows. See the Excel file for all rows.`, {
      x: M, y: y - 14, size: 8, font, color: GREY,
    });
  }
  return pdf.save();
}
