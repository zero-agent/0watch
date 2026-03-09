import { serve } from '@hono/node-server';
import { IndexerDB } from '../indexer/db.js';
import { createApp } from './app.js';

const DEFAULT_DB_PATH = process.env.DB_PATH ?? 'data/0watch.db';
const PORT = parseInt(process.env.API_PORT ?? '3001', 10);

const db = new IndexerDB(DEFAULT_DB_PATH);
const app = createApp(db);

serve({ fetch: app.fetch, port: PORT }, () => {
  console.log(`[0watch-api] listening on port ${PORT}`);
});
