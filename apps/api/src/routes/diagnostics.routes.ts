import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { env } from '../config/env.js';
import { isSuperAdmin, requireAuth } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';

const diagnosticsRouter = Router();

const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    return;
  }
  if (!isSuperAdmin(req.authUser)) {
    next(new AppError(403, 'FORBIDDEN', 'Super Admin access required.'));
    return;
  }
  next();
};

function sanitizedDatabaseHostname(): string | null {
  try {
    // URL.hostname intentionally excludes username, password, port, path, and query.
    return new URL(env.databaseUrl).hostname || null;
  } catch {
    return null;
  }
}

diagnosticsRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

diagnosticsRouter.get('/database-identity', requireAuth, requireSuperAdmin, async (req, res) => {
  const hostname = sanitizedDatabaseHostname();

  if (!env.databaseUrlConfigured) {
    res.status(503).json({
      success: false,
      data: {
        databaseUrlConfigured: false,
        databaseConnected: false,
        databaseName: null,
        schema: null,
        serverVersion: null,
        hostname,
      },
      error: {
        code: 'DATABASE_URL_NOT_CONFIGURED',
        message: 'A database connection is not explicitly configured.',
      },
    });
    return;
  }

  try {
    const result = await req.db.query<{
      database_name: string;
      schema_name: string | null;
      server_version: string;
    }>(
      `SELECT current_database() AS database_name,
              current_schema() AS schema_name,
              current_setting('server_version') AS server_version`,
    );
    const identity = result.rows[0];
    if (!identity) throw new Error('Database identity query returned no row.');

    res.json({
      success: true,
      data: {
        databaseUrlConfigured: true,
        databaseConnected: true,
        databaseName: identity.database_name,
        schema: identity.schema_name,
        serverVersion: identity.server_version,
        hostname,
      },
    });
  } catch {
    // Do not log or return the driver error: it may contain connection details.
    res.status(503).json({
      success: false,
      data: {
        databaseUrlConfigured: true,
        databaseConnected: false,
        databaseName: null,
        schema: null,
        serverVersion: null,
        hostname,
      },
      error: {
        code: 'DATABASE_CONNECTION_FAILED',
        message: 'The database identity could not be verified.',
      },
    });
  }
});

// Contain authentication/database failures inside this router so raw errors do
// not reach the application's general error logger or response middleware.
diagnosticsRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: { code: err.code, message: err.message },
    });
    return;
  }
  res.status(503).json({
    success: false,
    error: {
      code: 'DATABASE_DIAGNOSTIC_UNAVAILABLE',
      message: 'The database diagnostic is unavailable.',
    },
  });
});

export { diagnosticsRouter };
