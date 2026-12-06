import serverless from 'serverless-http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import type { DbPool } from '../db/client.js';
import { signAccessToken } from '../utils/crypto.js';

const originalDatabaseUrl = env.databaseUrl;
const originalDatabaseUrlConfigured = env.databaseUrlConfigured;

afterEach(() => {
  env.databaseUrl = originalDatabaseUrl;
  env.databaseUrlConfigured = originalDatabaseUrlConfigured;
});

function createFakeDb(options: { role?: string; databaseError?: Error } = {}) {
  const statements: string[] = [];
  const db = {
    async query(sql: string) {
      statements.push(sql);
      if (sql.includes('FROM users u')) {
        return { rows: [{
          id: 'diagnostic-user',
          email: 'diagnostic@example.test',
          full_name: 'Diagnostic User',
          status: 'ACTIVE',
          token_version: 0,
          role_code: options.role ?? 'SUPER_ADMIN',
          role_name: options.role ?? 'Super Admin',
          volunteer_id: null,
        }] };
      }
      if (sql.includes('FROM role_permissions')) return { rows: [] };
      if (sql.includes('WITH authorized_departments')) return { rows: [] };
      if (sql.includes('current_database()')) {
        if (options.databaseError) throw options.databaseError;
        return { rows: [{
          database_name: 'neondb',
          schema_name: 'public',
          server_version: '16.4',
        }] };
      }
      throw new Error('Unexpected query in diagnostic test.');
    },
    async withTransaction() { throw new Error('Transactions are not expected in diagnostic tests.'); },
    async close() {},
  } as unknown as DbPool;
  return { db, statements };
}

function createClient(db: DbPool) {
  const handler = serverless(createApp(db, { disableRateLimit: true }));
  return async (token?: string) => {
    const headers: Record<string, string> = { host: 'localhost' };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await handler({
      httpMethod: 'GET',
      path: '/api/v1/diagnostics/database-identity',
      headers,
      isBase64Encoded: false,
    }, {}) as { statusCode: number; headers?: Record<string, string>; body?: string };
    return {
      status: response.statusCode,
      headers: response.headers,
      body: JSON.parse(response.body ?? '{}') as Record<string, any>,
    };
  };
}

function tokenFor(userId = 'diagnostic-user') {
  return signAccessToken(userId, 0);
}

describe('database identity diagnostic', () => {
  it('requires authentication', async () => {
    const { db, statements } = createFakeDb();
    const response = await createClient(db)();

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(statements).toEqual([]);
  });

  it('allows only SUPER_ADMIN accounts', async () => {
    const { db } = createFakeDb({ role: 'DEPARTMENT_LEADER' });
    const response = await createClient(db)(tokenFor());

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('returns database identity with only the sanitized hostname', async () => {
    const connectionString = 'postgresql://hidden-user:hidden-password@ep-restless-block-bd12vnus-pooler.c-8.us-east-2.aws.neon.tech:5432/neondb?sslmode=require&token=hidden-query-secret';
    env.databaseUrlConfigured = true;
    env.databaseUrl = connectionString;
    const { db, statements } = createFakeDb();
    const response = await createClient(db)(tokenFor());

    expect(response.status).toBe(200);
    expect(response.headers?.['Cache-Control'] ?? response.headers?.['cache-control']).toBe('no-store');
    expect(response.body.data).toEqual({
      databaseUrlConfigured: true,
      databaseConnected: true,
      databaseName: 'neondb',
      schema: 'public',
      serverVersion: '16.4',
      hostname: 'ep-restless-block-bd12vnus-pooler.c-8.us-east-2.aws.neon.tech',
    });
    expect(statements.filter((sql) => sql.includes('current_database()'))).toHaveLength(1);
    expect(statements.find((sql) => sql.includes('current_database()'))?.trim().toUpperCase()).toMatch(/^SELECT\b/);

    const responseText = JSON.stringify(response.body);
    for (const secret of ['hidden-user', 'hidden-password', 'hidden-query-secret', connectionString]) {
      expect(responseText).not.toContain(secret);
    }
  });

  it('reports a missing explicit DATABASE_URL without querying the localhost fallback', async () => {
    env.databaseUrlConfigured = false;
    env.databaseUrl = 'postgresql://postgres:postgres@localhost:5432/yrc_sys_2';
    const { db, statements } = createFakeDb();
    const response = await createClient(db)(tokenFor());

    expect(response.status).toBe(503);
    expect(response.body.data).toMatchObject({
      databaseUrlConfigured: false,
      databaseConnected: false,
      databaseName: null,
      schema: null,
      serverVersion: null,
      hostname: 'localhost',
    });
    expect(response.body.error.code).toBe('DATABASE_URL_NOT_CONFIGURED');
    expect(statements.some((sql) => sql.includes('current_database()'))).toBe(false);
  });

  it('returns a generic connection failure without exposing raw database errors', async () => {
    env.databaseUrlConfigured = true;
    env.databaseUrl = 'postgresql://hidden-user:hidden-password@db.example.test/neondb';
    const { db } = createFakeDb({ databaseError: new Error('password=hidden-password postgresql://hidden-user:hidden-password@db.example.test/neondb') });
    const response = await createClient(db)(tokenFor());

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('DATABASE_CONNECTION_FAILED');
    expect(JSON.stringify(response.body)).not.toContain('hidden-user');
    expect(JSON.stringify(response.body)).not.toContain('hidden-password');
  });
});
