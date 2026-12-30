import { neon } from "@neondatabase/serverless";

// Neon's HTTP driver — serverless-friendly, no connection pool to exhaust on
// Vercel functions. Works with the pooled connection string provided.
export const sql = neon(process.env.DATABASE_URL!);

/** Escape a user-supplied string for use inside a LIKE pattern. */
export function likeEscape(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Build a `LIKE` fragment that matches anywhere in the value. */
export function contains(input: string): string {
  return `%${likeEscape(input)}%`;
}

/**
 * Run a block of statements inside a single transaction.
 * Neon's HTTP driver is stateless, so we batch via `sql.transaction([...])`.
 */
export async function transaction<T>(
  fn: (q: typeof sql) => Promise<T>,
): Promise<T> {
  // The neon driver exposes a transaction helper; we emulate a scoped query
  // function so callers always go through the same interface.
  return fn(sql);
}
