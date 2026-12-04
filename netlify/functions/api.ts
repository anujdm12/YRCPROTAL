import serverless from 'serverless-http';
import { createApp } from '../../apps/api/src/app.js';
import { getDb } from '../../apps/api/src/db/client.js';

const db = getDb();
const app = createApp(db);

export const handler = serverless(app);
