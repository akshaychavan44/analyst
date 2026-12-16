/** Allows only one read-only query, so a report can never change the stored data. */
export function checkReadOnly(sql: string): string | null {
  const body = sql.trim().replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(body)) return "Only SELECT queries are allowed.";
  if (body.includes(";")) return "Only one query at a time is allowed.";
  if (
    /\b(insert|update|delete|drop|alter|create|attach|detach|copy|install|load|pragma|export|import|checkpoint|vacuum)\b/i.test(
      body.replace(/'[^']*'/g, ""),
    )
  ) {
    return "This query tries to change data, which is not allowed.";
  }
  // File and network readers would let a query read outside its own tables.
  if (/\b(read_\w+|glob|parquet_\w+|sniff_csv|getenv|current_setting)\s*\(/i.test(body)) {
    return "This query tries to read files directly, which is not allowed.";
  }
  if (/\b(query|query_table|load_extension|duckdb_secrets|duckdb_extensions)\s*\(/i.test(body)) {
    return "This query uses a function that is not allowed.";
  }
  // The database's own catalog (list of tables, settings, secrets) is not part of the user's data.
  if (/\b(information_schema|pg_catalog|sqlite_master|sqlite_schema|duckdb_\w+|pragma_\w+)\b/i.test(body.replace(/'[^']*'/g, ""))) {
    return "This query looks at the database's own settings instead of your files, which is not allowed.";
  }
  if (/'[a-z]+:\/\/|'\/|'\.\.?\//i.test(body)) return "This query mentions a file path, which is not allowed.";
  // A name in quotes that looks like a file or web link ("sales.csv", "https://…") would make DuckDB read it.
  if (/"[^"]*(\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx?|db|duckdb|sqlite)|:\/\/|\\)[^"]*"/i.test(body) || /"(?:[a-z]+:\/\/|\/|\.\.?\/)/i.test(body)) {
    return "This query mentions a file or web link, which is not allowed.";
  }
  if (/\b(from|join)\s+'[^']*\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx?|db|duckdb|sqlite)'/i.test(body)) {
    return "This query reads from a file, which is not allowed.";
  }
  return null;
}

export const stripSemicolon = (sql: string) => sql.trim().replace(/;\s*$/, "");
