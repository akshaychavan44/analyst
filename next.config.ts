import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // DuckDB runs natively on the server for scheduled reports.
  serverExternalPackages: ["@duckdb/node-api", "@duckdb/node-bindings"],
  outputFileTracingIncludes: {
    // duckdb.node loads libduckdb.so at runtime, which the file tracer can't see.
    "/api/**": ["./node_modules/@duckdb/node-bindings-linux-x64/**"],
  },
  outputFileTracingExcludes: {
    // Vercel runs Linux x64 with glibc; leave out the other DuckDB builds (each is ~100 MB).
    "*": [
      "node_modules/@duckdb/node-bindings-linux-x64-musl/**",
      "node_modules/@duckdb/node-bindings-linux-arm64*/**",
      "node_modules/@duckdb/node-bindings-darwin-*/**",
      "node_modules/@duckdb/node-bindings-win32-*/**",
      "node_modules/@duckdb/duckdb-wasm/**",
      "public/duckdb/**",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
