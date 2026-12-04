import { PGlite } from '@electric-sql/pglite';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DbClient, DbPool } from '../db/client.js';

/**
 * Wraps an in-memory PGlite PostgreSQL instance behind the exact DbPool interface
 * used by pg.Pool, enabling full SQL migration, constraint, and transaction tests.
 */
export async function createTestPglitePool(): Promise<DbPool> {
  const pg = new PGlite();
  await pg.waitReady;

  const makeClient = (runner: {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
    exec?: (sql: string) => Promise<unknown>;
  }): DbClient => ({
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      // If multi-statement SQL without params (e.g. migration script), use runner.exec
      if (!params || params.length === 0) {
        const isMultiStatement =
          text.includes(';') &&
          text
            .split(';')
            .map((s) => s.replace(/--.*$/gm, '').trim())
            .filter(Boolean).length > 1;

        if (isMultiStatement && typeof runner.exec === 'function') {
          await runner.exec(text);
          return {
            rows: [] as T[],
            command: '',
            rowCount: 0,
            oid: 0,
            fields: [],
          };
        }
      }

      const res = await runner.query(text, params);
      return {
        rows: res.rows as T[],
        command: '',
        rowCount: res.affectedRows ?? res.rows.length,
        oid: 0,
        fields: [],
      };
    },
  });

  const rootClient = makeClient(pg);

  return {
    query: rootClient.query,
    async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => {
        const txClient = makeClient(tx);
        return fn(txClient);
      });
    },
    async close() {
      await pg.close();
    },
  };
}
