import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { change, count, money, monthName, monthsBack, percent, plural, shortMonth, type MonthReport } from "./report";

const hex = (h: string) => rgb(...([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]));
const INK = hex("#18181b");
const MUTED = hex("#6b6b73");
const LINE = hex("#e4e4e7");
const SOFT = hex("#f4f4f2");
const ACCENT = hex("#3d44e3");
const QUIET = hex("#b4b7f2");
const GOOD = hex("#15803d");
const BAD = hex("#b91c1c");

const [W, H, M] = [595, 842, 40];
const INNER = W - 2 * M;

interface Style {
  size: number;
  bold?: boolean;
  color?: RGB;
}

/** Page, pen position and text. The built-in PDF fonts only know Latin letters, so other names are drawn as small pictures. */
class Paper {
  page!: PDFPage;
  y = 0;
  private pictures = new Map<string, PDFImage | null>();
  constructor(
    readonly pdf: PDFDocument,
    private font: PDFFont,
    private boldFont: PDFFont,
  ) {
    this.newPage();
  }
  newPage() {
    this.page = this.pdf.addPage([W, H]);
    this.y = H - M;
  }
  /** Starts a new page when less than this much room is left. */
  room(height: number) {
    if (this.y - height < M + 16) this.newPage();
  }
  private clean = (s: string) => s.replace(/₹/g, "Rs. ").replace(/[\r\n\t]+/g, " ");
  private latin(s: string): boolean {
    try {
      this.font.encodeText(s);
      return true;
    } catch {
      return false;
    }
  }
  private canvas(s: string, { size, bold }: Style) {
    if (typeof document === "undefined") return null;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    ctx.font = `${bold ? "bold " : ""}${size * 4}px Helvetica, Arial, "Noto Sans", "Noto Sans Devanagari", sans-serif`;
    return ctx;
  }
  width(raw: string, style: Style): number {
    const s = this.clean(raw);
    if (this.latin(s)) return (style.bold ? this.boldFont : this.font).widthOfTextAtSize(s, style.size);
    const ctx = this.canvas(s, style);
    return ctx ? ctx.measureText(s).width / 4 : s.length * style.size * 0.55;
  }
  fit(raw: string, style: Style, width: number): string {
    if (this.width(raw, style) <= width) return raw;
    const letters = Array.from(raw);
    while (letters.length > 1 && this.width(`${letters.join("")}…`, style) > width) letters.pop();
    return `${letters.join("").trimEnd()}…`;
  }
  wrap(raw: string, style: Style, width: number): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of raw.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.width(next, style) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    return line ? [...lines, line] : lines;
  }
  async text(raw: string, x: number, y: number, style: Style, align: "left" | "right" | "center" = "left") {
    const s = this.clean(raw);
    const left = align === "left" ? x : x - this.width(raw, style) / (align === "right" ? 1 : 2);
    const color = style.color ?? INK;
    if (this.latin(s)) {
      this.page.drawText(s, { x: left, y, size: style.size, font: style.bold ? this.boldFont : this.font, color });
      return;
    }
    const key = `${s}|${style.size}|${style.bold}|${JSON.stringify(color)}`;
    if (!this.pictures.has(key)) this.pictures.set(key, await this.picture(s, style, color));
    const image = this.pictures.get(key);
    if (image) this.page.drawImage(image, { x: left, y: y - style.size * 0.4, width: image.width / 4, height: image.height / 4 });
    else this.page.drawText(Array.from(s, (c) => (this.latin(c) ? c : "?")).join(""), { x: left, y, size: style.size, font: this.font, color });
  }
  private async picture(s: string, style: Style, color: RGB): Promise<PDFImage | null> {
    const ctx = this.canvas(s, style);
    if (!ctx) return null;
    const font = ctx.font;
    ctx.canvas.width = Math.ceil(ctx.measureText(s).width) + 2;
    ctx.canvas.height = Math.ceil(style.size * 4 * 1.6);
    ctx.font = font; // changing the size resets it
    ctx.fillStyle = `rgb(${color.red * 255} ${color.green * 255} ${color.blue * 255})`;
    ctx.fillText(s, 0, style.size * 4 * 1.2);
    return this.pdf.embedPng(ctx.canvas.toDataURL("image/png"));
  }
  box(x: number, y: number, width: number, height: number, color: RGB) {
    this.page.drawRectangle({ x, y, width, height, color });
  }
  line(x1: number, y: number, x2: number, color = LINE, thickness = 0.6) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, color, thickness });
  }
}

/** 12.5 L, 3.1 Cr, 45 K: short enough for a chart. */
export function short(v: number, currency: string): string {
  const abs = Math.abs(v);
  const indian = currency === "₹" || currency === "";
  const [by, unit] = indian ? (abs >= 1e7 ? [1e7, " Cr"] : abs >= 1e5 ? [1e5, " L"] : abs >= 1e3 ? [1e3, " K"] : [1, ""]) : abs >= 1e6 ? [1e6, "M"] : abs >= 1e3 ? [1e3, "K"] : [1, ""];
  return `${v < 0 ? "-" : ""}${currency === "₹" ? "" : currency}${Number((abs / by).toFixed(abs / by >= 100 ? 0 : 1))}${unit}`;
}

/** A round number at or above v, for the top of the chart. */
function roundUp(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((n) => n * p).find((n) => n >= v)!;
}

async function trendChart(p: Paper, r: MonthReport) {
  const { currency, noun } = r.setup;
  const height = 150;
  p.room(height + 44);
  await p.text(`${noun} by month`, M, p.y - 11, { size: 11, bold: true });
  const hasTarget = r.trend.some((t) => t.target);
  if (hasTarget) {
    const label = { size: 8, color: MUTED };
    const at = W - M - p.width("Target", label);
    await p.text("Target", at, p.y - 10, label);
    p.line(at - 18, p.y - 7.5, at - 5, INK, 1.5);
  }
  p.y -= 22;
  const top = roundUp(Math.max(...r.trend.flatMap((t) => [t.amount ?? 0, t.target ?? 0])));
  const low = Math.min(0, ...r.trend.map((t) => t.amount ?? 0));
  const left = M + 38;
  const base = p.y - height + 16;
  const plot = height - 30;
  const at = (v: number) => base + ((v - low) / (top - low)) * plot;
  for (const f of [0, 0.5, 1]) {
    p.line(left, at(top * f), W - M);
    await p.text(short(top * f, currency), left - 6, at(top * f) - 2.5, { size: 7.5, color: MUTED }, "right");
  }
  const step = (W - M - left) / r.trend.length;
  const bar = Math.min(30, step * 0.62);
  const highest = Math.max(...r.trend.map((t) => t.amount ?? 0));
  for (const [i, t] of r.trend.entries()) {
    const mid = left + step * (i + 0.5);
    const current = t.month === r.month;
    if (t.amount !== null && t.amount !== 0) {
      const [a, b] = [at(0), at(t.amount)];
      p.box(mid - bar / 2, Math.min(a, b), bar, Math.max(0.5, Math.abs(b - a)), current ? ACCENT : QUIET);
    }
    if (t.target) p.line(mid - bar / 2 - 3, at(t.target), mid + bar / 2 + 3, INK, 1.5);
    // Numbers only where the eye goes: this month, last month and the best month.
    if (t.amount !== null && (current || i === r.trend.length - 2 || t.amount === highest)) {
      const over = Math.max(at(t.amount), t.target && Math.abs(at(t.target) - at(t.amount)) < 12 ? at(t.target) : 0);
      await p.text(short(t.amount, currency), mid, over + 4, { size: 7.5, bold: current, color: INK }, "center");
    }
    await p.text(shortMonth(t.month), mid, base - 12, { size: 7.5, bold: current, color: current ? INK : MUTED }, "center");
  }
  p.y -= height + 14;
}

async function breakdown(p: Paper, r: MonthReport, part: MonthReport["parts"][number]) {
  const { currency } = r.setup;
  const row = 17;
  p.room(33 + row * part.rows.length);
  await p.text(`By ${part.breakdown.label.toLowerCase()}`, M, p.y - 11, { size: 11, bold: true });
  p.y -= 20;
  const hasTarget = part.rows.some((x) => x.target);
  const last = r.beforeLabel.replace(/ (\d{4})$/, "");
  // Right edges of the number columns.
  const columns = [
    { title: monthName(r.month).replace(/ \d{4}$/, ""), width: 72 },
    { title: "Share", width: 42 },
    ...(r.before ? [{ title: last.length > 12 ? last.replace(/([A-Z][a-z]{2})[a-z]+$/, "$1") : last, width: 72 }, { title: "Change", width: 52 }] : []),
    ...(hasTarget ? [{ title: "Target", width: 66 }, { title: "Reached", width: 46 }] : []),
  ];
  const numbers = columns.reduce((n, c) => n + c.width, 0);
  const nameWidth = Math.min(150, (INNER - numbers) * 0.62);
  const barLeft = M + nameWidth + 6;
  const barWidth = INNER - numbers - nameWidth - 12;
  const share = (v: number) => (Math.abs(v) >= 100 ? percent(v) : `${v.toFixed(1)}%`);
  const most = Math.max(...part.rows.map((x) => x.now), 1);
  const head = async () => {
    let x = W - M - numbers;
    for (const c of columns) {
      x += c.width;
      await p.text(p.fit(c.title, { size: 7.5 }, c.width - 4), x, p.y - 8, { size: 7.5, color: MUTED }, "right");
    }
    p.line(M, p.y - 13, W - M);
    p.y -= 13;
  };
  await head();
  for (const [n, x] of part.rows.entries()) {
    if (p.y - row < M + 16) {
      p.newPage();
      await head();
    }
    const y = p.y - 11.5;
    const size = 8.5;
    await p.text(p.fit(x.name, { size }, nameWidth), M, y, { size });
    if (x.now > 0) p.box(barLeft, y - 1, Math.max(1, (x.now / most) * barWidth), 8, part.others && n === part.rows.length - 1 ? QUIET : ACCENT);
    const c = change(x.now, x.before);
    const cells: [string, RGB?][] = [
      [money(Math.round(x.now), currency)],
      [r.now.amount > 0 ? share((x.now / r.now.amount) * 100) : "-", MUTED],
      ...(r.before ? ([[money(Math.round(x.before ?? 0), currency), MUTED], [c === null ? (x.now > 0 && !x.before ? "new" : "-") : `${c > 0 ? "+" : ""}${share(c)}`]] as [string, RGB?][]) : []),
      ...(hasTarget ? ([[x.target ? money(Math.round(x.target), currency) : "-", MUTED], [x.target ? share((x.now / x.target) * 100) : "-"]] as [string, RGB?][]) : []),
    ];
    let right = W - M - numbers;
    for (const [i, [value, color]] of cells.entries()) {
      right += columns[i].width;
      await p.text(value, right, y, { size, color }, "right");
    }
    p.line(M, p.y - row, W - M);
    p.y -= row;
  }
  p.y -= 20;
}

export async function monthPdf(r: MonthReport, today = new Date()): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Monthly report ${monthName(r.month)}`);
  pdf.setCreator("AskSheet");
  const p = new Paper(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  const { currency, noun, row } = r.setup;

  await p.text(`Monthly ${noun.toLowerCase()} report`, M, p.y - 10, { size: 10, color: MUTED });
  await p.text(p.fit(r.source, { size: 8.5 }, 250), W - M, p.y - 10, { size: 8.5, color: MUTED }, "right");
  await p.text(monthName(r.month), M, p.y - 38, { size: 24, bold: true });
  p.y -= 56;

  const lines = r.summary.map((s) => p.wrap(s, { size: 10 }, INNER - 28));
  const notes = r.notes.flatMap((n) => p.wrap(n, { size: 8.5 }, INNER - 28));
  const box = lines.flat().length * 14 + lines.length * 4 + 16 + (notes.length ? notes.length * 12 + 4 : 0);
  p.box(M, p.y - box, INNER, box, SOFT);
  p.y -= 20;
  for (const sentence of lines) {
    for (const l of sentence) {
      await p.text(l, M + 14, p.y - 1, { size: 10 });
      p.y -= 14;
    }
    p.y -= 4;
  }
  if (notes.length) p.y -= 2;
  for (const l of notes) {
    await p.text(l, M + 14, p.y - 1, { size: 8.5, color: MUTED });
    p.y -= 12;
  }
  if (notes.length) p.y -= 2;
  p.y -= 16;

  const average = (a: { amount: number; rows: number } | null) => (a?.rows ? a.amount / a.rows : null);
  const cards: { title: string; value: string; c: number | null; note?: string; good?: boolean }[] = [
    { title: noun, value: money(Math.round(r.now.amount), currency), c: change(r.now.amount, r.before?.amount) },
    { title: plural(row, 2).replace(/^./, (x) => x.toUpperCase()), value: count(r.now.rows), c: change(r.now.rows, r.before?.rows) },
    { title: `Average per ${row}`, value: money(Math.round(average(r.now) ?? 0), currency), c: change(average(r.now) ?? 0, average(r.before)) },
  ];
  if (r.target) cards.push({ title: "Target reached", value: percent((r.now.amount / r.target) * 100), c: null, note: `of ${money(Math.round(r.target), currency)}`, good: r.now.amount >= r.target });
  else if (r.now.quantity !== null) cards.push({ title: "Quantity", value: count(r.now.quantity), c: change(r.now.quantity, r.before?.quantity) });
  const gap = 10;
  const width = (INNER - gap * (cards.length - 1)) / cards.length;
  for (const [i, c] of cards.entries()) {
    const x = M + i * (width + gap);
    p.page.drawRectangle({ x, y: p.y - 62, width, height: 62, borderColor: LINE, borderWidth: 0.8 });
    await p.text(p.fit(c.title, { size: 8.5 }, width - 16), x + 9, p.y - 16, { size: 8.5, color: MUTED });
    let size = 15;
    while (size > 9 && p.width(c.value, { size, bold: true }) > width - 16) size -= 0.5;
    await p.text(c.value, x + 9, p.y - 35, { size, bold: true });
    const than = r.upTo ? "the same days" : shortMonth(monthsBack(r.month, 1));
    const note = c.note ?? (c.c === null ? "" : Math.abs(c.c) < 0.05 ? `same as ${than}` : `${c.c > 0 ? "+" : ""}${percent(c.c)} from ${than}`);
    // More sales is good; whether more expenses are good is for the reader to say.
    const color = noun === "Sales" && (c.good !== undefined || (c.c !== null && Math.abs(c.c) >= 0.05)) ? ((c.good ?? c.c! >= 0) ? GOOD : BAD) : MUTED;
    if (note) await p.text(p.fit(note, { size: 8 }, width - 16), x + 9, p.y - 51, { size: 8, color });
  }
  p.y -= 86;

  if (r.trend.length > 1) await trendChart(p, r);
  for (const part of r.parts) await breakdown(p, r, part);

  const pages = pdf.getPages();
  const made = `Made with AskSheet on ${today.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}`;
  for (const [i, page] of pages.entries()) {
    p.page = page;
    await p.text(made, M, 24, { size: 7.5, color: MUTED });
    await p.text(`Page ${i + 1} of ${pages.length}`, W - M, 24, { size: 7.5, color: MUTED }, "right");
  }
  return pdf.save();
}
