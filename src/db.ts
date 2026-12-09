// Shared PostgreSQL connection settings (matches docker-compose.yml).
// The password comes from .env (or the container environment) and is never logged.
// POSTGRES_HOST and POSTGRES_PORT default to the local development database.
import 'dotenv/config';
import pg from 'pg';

function connectionConfig(): pg.ClientConfig {
  const password = process.env.POSTGRES_PASSWORD;
  if (!password) throw new Error('POSTGRES_PASSWORD is not set (expected in .env)');
  const port = Number(process.env.POSTGRES_PORT ?? 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('POSTGRES_PORT is not a valid port');
  return {
    host: process.env.POSTGRES_HOST ?? '127.0.0.1',
    port,
    user: 'cra',
    database: 'cra',
    password,
  };
}

export async function connect(): Promise<pg.Client> {
  const client = new pg.Client(connectionConfig());
  await client.connect();
  return client;
}

/** A connection pool, for long-running servers that handle concurrent requests. */
export function createPool(max = 10): pg.Pool {
  return new pg.Pool({ ...connectionConfig(), max, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000 });
}

/** pgvector text literal, e.g. "[0.1,0.2,...]", for use with a ::vector cast. */
export function toVectorLiteral(v: number[]): string {
  return `[${v.join(',')}]`;
}
