// Shared PostgreSQL connection settings (matches docker-compose.yml).
// The password comes from .env and is never logged.
import 'dotenv/config';
import pg from 'pg';

export async function connect(): Promise<pg.Client> {
  const password = process.env.POSTGRES_PASSWORD;
  if (!password) throw new Error('POSTGRES_PASSWORD is not set (expected in .env)');

  const client = new pg.Client({
    host: '127.0.0.1',
    port: 5432,
    user: 'cra',
    database: 'cra',
    password,
  });
  await client.connect();
  return client;
}

/** pgvector text literal, e.g. "[0.1,0.2,...]", for use with a ::vector cast. */
export function toVectorLiteral(v: number[]): string {
  return `[${v.join(',')}]`;
}
