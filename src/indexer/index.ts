import { readFileSync, existsSync } from 'fs';
import { IndexerDB } from './db.js';
import { BlockWatcher } from './watcher.js';
import { createLogger } from '../shared/logger.js';
import type {
  Address,
  IndexerConfig,
  TransactionRecord,
  AnomalyRecord,
  WalletRecord,
} from './types.js';

export type { Address, IndexerConfig, TransactionRecord, AnomalyRecord, WalletRecord };
export { decodeTransaction, SELECTORS } from './decoder.js';
export { detectAnomalies } from './anomaly.js';

interface WatchedAddressEntry {
  address: string;
  label?: string;
}

interface WatchedAddressesConfig {
  addresses: WatchedAddressEntry[];
}

const logger = createLogger('0watch-indexer');
const BASE_RPC = 'https://base.drpc.org';

export const DEFAULT_CONFIG: IndexerConfig = {
  chainId: 8453,
  rpcUrl: BASE_RPC,
  dbPath: 'data/0watch.db',
  pollIntervalMs: 2000,
  velocityWindowBlocks: 10,
  velocityThresholdEth: 1.0,
  largeTransferThresholdPct: 50,
};

export function loadWatchedAddresses(configPath: string): WatchedAddressEntry[] {
  if (!existsSync(configPath)) {
    logger.warn('config file not found', { configPath });
    return [];
  }
  try {
    const raw = readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as WatchedAddressesConfig;
    if (!Array.isArray(parsed.addresses)) {
      logger.error('invalid config: addresses must be an array', { configPath });
      return [];
    }
    return parsed.addresses;
  } catch (err) {
    logger.error('failed to load config', { configPath, error: err });
    return [];
  }
}

export class ZeroWatch {
  private db: IndexerDB;
  private watcher: BlockWatcher;

  constructor(config: Partial<IndexerConfig> = {}, watchedAddressesConfigPath?: string) {
    const fullConfig: IndexerConfig = { ...DEFAULT_CONFIG, ...config };
    this.db = new IndexerDB(fullConfig.dbPath);
    this.watcher = new BlockWatcher(fullConfig, this.db);

    if (watchedAddressesConfigPath) {
      const entries = loadWatchedAddresses(watchedAddressesConfigPath);
      for (const entry of entries) {
        this.db.addWallet(entry.address as Address, entry.label ?? '');
      }
    }
  }

  start(): void {
    this.db.setIndexerStatus('starting', null);
    this.watcher.start();
    this.db.setIndexerStatus('running', null);
    logger.info('indexer started', {
      watchedWalletCount: this.db.getWallets().length,
      lastSyncedBlock: this.db.getLastIndexedBlock(),
    });
  }

  async stop(): Promise<void> {
    this.db.setIndexerStatus('stopping', null);
    await this.watcher.stop();
    this.db.setIndexerStatus('stopped', null);
    this.db.close();
    logger.info('indexer stopped');
  }

  registerWallet(address: Address, label = ''): void {
    this.db.addWallet(address, label);
    logger.info('wallet registered', {
      address: address.toLowerCase(),
      label,
    });
  }

  unregisterWallet(address: Address): void {
    this.db.removeWallet(address);
  }

  getWallets(): WalletRecord[] {
    return this.db.getWallets();
  }

  getTransactions(walletAddress: Address, limit = 100): TransactionRecord[] {
    return this.db.getTransactionsForWallet(walletAddress, limit);
  }

  getAnomalies(walletAddress?: Address, limit = 50): AnomalyRecord[] {
    return this.db.getAnomalies(walletAddress, limit);
  }

  getEthBalance(walletAddress: Address): string | null {
    const record = this.db.getBalance(walletAddress, 'ETH');
    return record?.balance ?? null;
  }
}
