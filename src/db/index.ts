import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err) => {
      const code = (err as { code?: string })?.code ?? '';
      const message = err?.message ?? '';
      const isIdleDisconnect =
        message.includes('Connection terminated unexpectedly') ||
        code === 'ECONNRESET' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';

      // pg.Pool automatically evicts dead idle clients and opens a fresh one on the next query.
      if (isIdleDisconnect) {
        console.warn('Idle PostgreSQL connection closed by server; pool will replace on next request.');
        return;
      }
      console.error('PostgreSQL pool client error:', message, code);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
