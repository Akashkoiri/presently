import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";

declare global {
  var __presentlyPrismaPool: Pool | undefined;
  var __presentlyPrismaClient: PrismaClient | undefined;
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

function getPgPool(): Pool {
  if (!globalThis.__presentlyPrismaPool) {
    const connectionString = getDatabaseUrl();
    const caCert = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
    const isServerless = Boolean(process.env.VERCEL);
    const pool = new Pool({
      connectionString,
      max: isServerless ? 2 : 5,
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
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
    globalThis.__presentlyPrismaPool = pool;
  }
  return globalThis.__presentlyPrismaPool;
}

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg(getPgPool());
  return new PrismaClient({ adapter });
}

export function getPrisma(): PrismaClient {
  if (!globalThis.__presentlyPrismaClient) {
    globalThis.__presentlyPrismaClient = createPrismaClient();
  }
  return globalThis.__presentlyPrismaClient;
}
