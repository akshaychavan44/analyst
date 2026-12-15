/** Turns a normal Google Sheets link into its CSV download link (or null if it isn't one). */
export function sheetExportUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.hostname !== "docs.google.com") return null;
  const gid = url.searchParams.get("gid") ?? url.hash.match(/gid=(\d+)/)?.[1] ?? "0";
  if (!/^\d+$/.test(gid)) return null;

  const published = url.pathname.match(/^\/spreadsheets\/d\/e\/([\w-]+)/);
  if (published) {
    return `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=csv&gid=${gid}`;
  }
  const normal = url.pathname.match(/^\/spreadsheets\/d\/([\w-]+)/);
  if (normal) {
    return `https://docs.google.com/spreadsheets/d/${normal[1]}/export?format=csv&gid=${gid}`;
  }
  return null;
}

/** Largest Google Sheet we read (about 300k rows × 20 columns). */
export const SHEET_MAX_BYTES = 50 * 1024 * 1024;
