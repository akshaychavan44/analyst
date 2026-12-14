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
  if (/'[a-z]+:\/\/|'\/|'\.\.?\//i.test(body)) return "This query mentions a file path, which is not allowed.";
  return null;
}

export const stripSemicolon = (sql: string) => sql.trim().replace(/;\s*$/, "");
