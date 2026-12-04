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
import { settingsRouter } from './routes/settings.routes.js';
import { usersRouter } from './routes/users.routes.js';
import { volunteersRouter } from './routes/volunteers.routes.js';
import { AppError, errorMiddleware } from './utils/errors.js';

export function createApp(db: DbPool, options?: { disableRateLimit?: boolean }) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: env.clientOrigin.split(',').map((s) => s.trim()),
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
    app.use('/api/v1/auth/login', authLimiter);
    app.use('/api/v1/auth/register', authLimiter);
    app.use('/api/v1/auth/forgot-password', authLimiter);

    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    });
    app.use('/api/v1', apiLimiter);
  }

  // CSRF Origin defense for state-changing requests authenticated via cookies
  app.use('/api/v1', (req, _res, next) => {
    const method = req.method.toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const hasAuthHeader = Boolean(req.headers.authorization);
      const hasCookie = Boolean(req.headers.cookie?.includes('yrc_'));
      const origin = req.headers.origin;
      if (!hasAuthHeader && hasCookie && origin) {
        const allowed = env.clientOrigin.split(',').map((s) => s.trim());
        if (!allowed.includes(origin)) {
          return next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin request rejected.'));
        }
      }
    }
    next();
  });

  app.get('/api/v1/health', async (req, res, next) => {
    try {
      await req.db.query('SELECT 1');
      res.json({
        success: true,
        data: {
          system: SYSTEM_NAME,
          institution: INSTITUTION_NAME,
          status: 'HEALTHY',
          timestamp: new Date().toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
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
