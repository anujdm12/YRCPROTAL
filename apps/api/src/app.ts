import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { INSTITUTION_NAME, SYSTEM_NAME } from '@yrc/shared';
import { env } from './config/env.js';
import type { DbPool } from './db/client.js';
import { announcementsRouter } from './routes/announcements.routes.js';
import { attendanceRouter } from './routes/attendance.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { batchesRouter } from './routes/batches.routes.js';
import { certificatesRouter } from './routes/certificates.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { departmentsRouter } from './routes/departments.routes.js';
import { eligibilityRouter } from './routes/eligibility.routes.js';
import { eventsRouter } from './routes/events.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { passwordResetsRouter } from './routes/password-resets.routes.js';
import { settingsRouter } from './routes/settings.routes.js';
import { usersRouter } from './routes/users.routes.js';
import { volunteersRouter } from './routes/volunteers.routes.js';
import { AppError, errorMiddleware } from './utils/errors.js';

export function createApp(db: DbPool, options?: { disableRateLimit?: boolean }) {
  const app = express();
  const normalizeOrigin = (origin: string) => origin.trim().replace(/\/+$/, '');
  // Configured origins plus the URLs Netlify assigns to this deploy, so the site's own
  // domains are always trusted even when CLIENT_ORIGIN is missing or out of date.
  const allowedClientOrigins = [
    ...env.clientOrigin.split(','),
    process.env.URL,
    process.env.DEPLOY_URL,
    process.env.DEPLOY_PRIME_URL,
  ]
    .filter((origin): origin is string => Boolean(origin?.trim()))
    .map(normalizeOrigin);

  // A request whose Origin matches the host it was sent to is same-origin and never a CSRF risk.
  const isSameOriginRequest = (req: express.Request, origin: string): boolean => {
    let originHost: string;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      return false;
    }
    const forwardedHost = req.headers['x-forwarded-host'];
    const candidateHosts = [
      ...(Array.isArray(forwardedHost) ? forwardedHost : forwardedHost ? forwardedHost.split(',') : []),
      req.headers.host,
    ]
      .filter((host): host is string => Boolean(host))
      .map((host) => host.trim().toLowerCase());
    return candidateHosts.includes(originHost);
  };
  let registrationIdentityLimiter: ReturnType<typeof rateLimit> | undefined;
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: allowedClientOrigins,
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Attach DB pool per request
  app.use((req, _res, next) => {
    req.db = db;
    next();
  });

  if (!options?.disableRateLimit) {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 40,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Please try again later.' },
      },
    });
    const volunteerRegistrationLimiter = rateLimit({
      windowMs: 60 * 60 * 1000,
      max: 100,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: { code: 'REGISTRATION_RATE_LIMITED', message: 'Too many registration attempts. Please try again in an hour.' },
      },
    });
    registrationIdentityLimiter = rateLimit({
      windowMs: 60 * 60 * 1000,
      max: 5,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => typeof req.body?.registrationNumber !== 'string' || !req.body.registrationNumber.trim(),
      keyGenerator: (req) => req.body.registrationNumber.trim().toUpperCase(),
      message: {
        success: false,
        error: { code: 'REGISTRATION_IDENTITY_RATE_LIMITED', message: 'Too many attempts for this registration number. Please try again in an hour.' },
      },
    });
    app.use('/api/v1/auth/login', authLimiter);
    app.use('/api/v1/auth/register', volunteerRegistrationLimiter);
    app.use('/api/v1/auth/registration-status', authLimiter);

    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    });
    app.use('/api/v1', apiLimiter);
  }
  if (registrationIdentityLimiter) {
    app.use('/api/v1/auth/register', registrationIdentityLimiter);
  }

  // CSRF Origin defense for state-changing requests authenticated via cookies
  app.use('/api/v1', (req, _res, next) => {
    const method = req.method.toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const hasAuthHeader = Boolean(req.headers.authorization);
      const hasCookie = Boolean(req.headers.cookie?.includes('yrc_'));
      const origin = req.headers.origin;
      if (!hasAuthHeader && hasCookie && origin) {
        if (!allowedClientOrigins.includes(normalizeOrigin(origin)) && !isSameOriginRequest(req, origin)) {
          return next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin request rejected.'));
        }
      }
    }
    next();
  });

  app.get('/api/v1/health', async (req, res, next) => {
    try {
      await req.db.query('SELECT 1');
      const requiredMigration = '006_admin_password_resets.sql';
      const migration = await req.db.query<{ filename: string }>(
        `SELECT filename FROM schema_migrations WHERE filename = $1 LIMIT 1`,
        [requiredMigration],
      );
      if (!migration.rows[0]) {
        res.status(503).json({
          success: false,
          error: { code: 'DATABASE_MIGRATIONS_PENDING', message: 'Database setup is incomplete. Apply the latest migrations before signing in.' },
        });
        return;
      }
      res.json({
        success: true,
        data: {
          system: SYSTEM_NAME,
          institution: INSTITUTION_NAME,
          status: 'HEALTHY',
          databaseSchema: requiredMigration,
          timestamp: new Date().toISOString(),
        },
      });
    } catch (err) {
      if ((err as { code?: string })?.code === '42P01') {
        res.status(503).json({
          success: false,
          error: { code: 'DATABASE_MIGRATIONS_PENDING', message: 'Database setup is incomplete. Apply the latest migrations before signing in.' },
        });
        return;
      }
      next(err);
    }
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/password-resets', passwordResetsRouter);
  app.use('/api/v1/departments', departmentsRouter);
  app.use('/api/v1/volunteers', volunteersRouter);
  app.use('/api/v1/batches', batchesRouter);
  app.use('/api/v1/events', eventsRouter);
  app.use('/api/v1/attendance', attendanceRouter);
  app.use('/api/v1/certificates', certificatesRouter);
  app.use('/api/v1/eligibility', eligibilityRouter);
  app.use('/api/v1/announcements', announcementsRouter);
  app.use('/api/v1/reports', reportsRouter);
  app.use('/api/v1/settings', settingsRouter);
  app.use('/api/v1/dashboard', dashboardRouter);

  app.use((_req, _res, next) => {
    next(new AppError(404, 'ROUTE_NOT_FOUND', 'API endpoint not found.'));
  });

  app.use(errorMiddleware);
  return app;
}
