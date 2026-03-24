import { serve } from '@hono/node-server';
import { IndexerDB } from '../indexer/db.js';
import { createApp } from './app.js';
import { createLogger } from '../shared/logger.js';

type ShutdownSignal = 'SIGINT' | 'SIGTERM';

const DEFAULT_DB_PATH = process.env.DB_PATH ?? 'data/0watch.db';
const PORT = parseInt(process.env.API_PORT ?? '3001', 10);

const db = new IndexerDB(DEFAULT_DB_PATH);
const app = createApp(db);
const logger = createLogger('0watch-api');

const server = serve({ fetch: app.fetch, port: PORT }, () => {
  logger.info('api listening', { port: PORT, dbPath: DEFAULT_DB_PATH });
});

function shutdown(signal: ShutdownSignal): void {
  logger.info('received shutdown signal', { signal });
  server.close();
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
