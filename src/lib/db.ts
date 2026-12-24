import { Pool, type PoolClient, type QueryResultRow } from "pg";

declare global {
  var __presentlyPgPool: Pool | undefined;
}

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "DATABASE_URL is not configured. Set it in .env to your Supabase Postgres connection string."
    );
  }
  return url;
}

function isLocalhost(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

export function getPool(): Pool {
  if (!globalThis.__presentlyPgPool) {
    const connectionString = getDatabaseUrl();
    globalThis.__presentlyPgPool = new Pool({
      connectionString,
      max: process.env.NODE_ENV === "production" ? 10 : 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocalhost(connectionString)
        ? false
        : { rejectUnauthorized: false },
    });
  }
  return globalThis.__presentlyPgPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
