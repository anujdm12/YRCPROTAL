import { createApp } from './app.js';
import { env } from './config/env.js';
import { getDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';

async function bootstrap() {
  const db = getDb();
  try {
    await runMigrations(db);
  } catch (err) {
    await db.close();
    throw new Error('Database migrations failed; API startup aborted to prevent an unusable login service.', { cause: err });
  }

  const app = createApp(db);
  const server = app.listen(env.port, () => {
    console.log(
      `[YRC SYS 2.0] Kristu Jayanti University (KJU), Bengaluru API listening on http://localhost:${env.port}`,
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[YRC SYS 2.0] API startup failed:', err);
  process.exitCode = 1;
});
