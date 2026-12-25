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
    const caCert = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
    const pool = new Pool({
      connectionString,
      max: process.env.NODE_ENV === "production" ? 10 : 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocalhost(connectionString)
        ? false
        : {
            rejectUnauthorized: process.env.DATABASE_SSL_NO_VERIFY !== "true",
            ...(caCert ? { ca: caCert } : {}),
          },
    });
    pool.on("error", (err) => {
      console.error("[pg-pool] unexpected idle client error:", err.message);
    });
    globalThis.__presentlyPgPool = pool;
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
  let rollbackError: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rbErr) {
      rollbackError =
        rbErr instanceof Error ? rbErr : new Error(String(rbErr));
      console.error("[pg-tx] rollback failed:", rollbackError.message);
    }
    throw error;
  } finally {
    client.release(rollbackError);
  }
}
