import { ZeroWatch } from './index.js';
import { createLogger } from '../shared/logger.js';

type ShutdownSignal = 'SIGINT' | 'SIGTERM';

const watchedAddressesPath = process.argv[2] ?? 'configs/watched-addresses.json';
const dbPath = process.env.DB_PATH;

const watch = new ZeroWatch(dbPath ? { dbPath } : {}, watchedAddressesPath);
const logger = createLogger('0watch-indexer');

let stopping = false;

async function shutdown(signal: ShutdownSignal): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info('received shutdown signal', { signal });
  await watch.stop();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.on('uncaughtException', (error) => {
  logger.error('uncaught exception', { error });
  process.exitCode = 1;
  void shutdown('SIGTERM');
});

process.on('unhandledRejection', (error) => {
  logger.error('unhandled rejection', { error });
  process.exitCode = 1;
  void shutdown('SIGTERM');
});

watch.start();
