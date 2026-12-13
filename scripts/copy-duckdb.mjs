// Copies the DuckDB engine files into public/duckdb so the app serves them itself
// (no outside CDN needed). Runs automatically before `dev` and `build`.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm"));
const out = join(process.cwd(), "public", "duckdb");
mkdirSync(out, { recursive: true });
for (const f of ["duckdb-eh.wasm", "duckdb-mvp.wasm", "duckdb-browser-eh.worker.js", "duckdb-browser-mvp.worker.js"]) {
  copyFileSync(join(dist, f), join(out, f));
}
console.log("DuckDB files copied to public/duckdb");
