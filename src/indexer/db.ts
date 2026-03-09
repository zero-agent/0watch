import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import type { Database as DB } from 'better-sqlite3';
import type {
  Address,
  WalletRecord,
  TransactionRecord,
  AnomalyRecord,
  BalanceRecord,
  WebhookRecord,
  WebhookDeliveryRecord,
} from './types.js';
import type { IndexerHealth, IndexerRuntimeStatus } from './health.js';

export class IndexerDB {
  private db: DB;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS wallets (
        address TEXT PRIMARY KEY,
        label TEXT NOT NULL DEFAULT '',
        added_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transactions (
        hash TEXT PRIMARY KEY,
        block_number INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        from_address TEXT NOT NULL,
        to_address TEXT,
        value_wei TEXT NOT NULL,
        tx_type TEXT NOT NULL,
        decoded_data TEXT,
        gas_used INTEGER NOT NULL,
        status INTEGER NOT NULL,
        chain_id INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_txs_from ON transactions(from_address);
      CREATE INDEX IF NOT EXISTS idx_txs_to ON transactions(to_address);
      CREATE INDEX IF NOT EXISTS idx_txs_block ON transactions(block_number);

      CREATE TABLE IF NOT EXISTS anomalies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wallet_address TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        anomaly_type TEXT NOT NULL,
        severity TEXT NOT NULL,
        details TEXT NOT NULL,
        detected_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_anomalies_wallet ON anomalies(wallet_address);

      CREATE TABLE IF NOT EXISTS balances (
        wallet_address TEXT NOT NULL,
        asset TEXT NOT NULL,
        balance TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (wallet_address, asset)
      );

      CREATE TABLE IF NOT EXISTS webhooks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT NOT NULL,
        wallet_address TEXT NOT NULL,
        threshold_eth REAL NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_webhooks_wallet ON webhooks(wallet_address);

      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        webhook_id INTEGER NOT NULL,
        webhook_url TEXT NOT NULL,
        wallet_address TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        event TEXT NOT NULL,
        status TEXT NOT NULL,
        error TEXT,
        delivered_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_wallet
        ON webhook_deliveries(wallet_address, delivered_at DESC);

      CREATE TABLE IF NOT EXISTS indexer_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  addWallet(address: Address, label = ''): void {
    this.db
      .prepare(`INSERT OR IGNORE INTO wallets (address, label, added_at) VALUES (?, ?, ?)`)
      .run(address.toLowerCase(), label, Date.now());
  }

  removeWallet(address: Address): void {
    this.db.prepare(`DELETE FROM wallets WHERE address = ?`).run(address.toLowerCase());
  }

  getWallets(): WalletRecord[] {
    const rows = this.db.prepare(`SELECT * FROM wallets`).all() as Array<{
      address: string;
      label: string;
      added_at: number;
    }>;
    return rows.map((row) => ({
      address: row.address as Address,
      label: row.label,
      addedAt: row.added_at,
    }));
  }

  isWatched(address: Address): boolean {
    const row = this.db.prepare(`SELECT 1 FROM wallets WHERE address = ?`).get(address.toLowerCase());
    return row !== undefined;
  }

  insertTransaction(tx: TransactionRecord): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO transactions
         (hash, block_number, timestamp, from_address, to_address, value_wei,
          tx_type, decoded_data, gas_used, status, chain_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        tx.hash,
        tx.blockNumber,
        tx.timestamp,
        tx.fromAddress.toLowerCase(),
        tx.toAddress?.toLowerCase() ?? null,
        tx.valueWei,
        tx.txType,
        tx.decodedData
          ? JSON.stringify(tx.decodedData, (_key, value) =>
              typeof value === 'bigint' ? value.toString() : value
            )
          : null,
        tx.gasUsed,
        tx.status,
        tx.chainId
      );
  }

  getTransactionsForWallet(address: Address, limit = 100): TransactionRecord[] {
    const addr = address.toLowerCase();
    const rows = this.db
      .prepare(
        `SELECT * FROM transactions
         WHERE from_address = ? OR to_address = ?
         ORDER BY block_number DESC LIMIT ?`
      )
      .all(addr, addr, limit) as Array<Record<string, unknown>>;
    return rows.map((row) => this.rowToTx(row));
  }

  getTransactionsSince(address: Address, blockNumber: number): TransactionRecord[] {
    const addr = address.toLowerCase();
    const rows = this.db
      .prepare(
        `SELECT * FROM transactions
         WHERE (from_address = ? OR to_address = ?) AND block_number >= ?
         ORDER BY block_number ASC`
      )
      .all(addr, addr, blockNumber) as Array<Record<string, unknown>>;
    return rows.map((row) => this.rowToTx(row));
  }

  insertAnomaly(anomaly: AnomalyRecord): number {
    const result = this.db
      .prepare(
        `INSERT INTO anomalies
         (wallet_address, tx_hash, anomaly_type, severity, details, detected_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        anomaly.walletAddress.toLowerCase(),
        anomaly.txHash,
        anomaly.anomalyType,
        anomaly.severity,
        JSON.stringify(anomaly.details),
        anomaly.detectedAt
      );
    return result.lastInsertRowid as number;
  }

  getAnomalies(walletAddress?: Address, limit = 50): AnomalyRecord[] {
    let rows: Array<Record<string, unknown>>;
    if (walletAddress) {
      rows = this.db
        .prepare(
          `SELECT * FROM anomalies WHERE wallet_address = ?
           ORDER BY detected_at DESC LIMIT ?`
        )
        .all(walletAddress.toLowerCase(), limit) as Array<Record<string, unknown>>;
    } else {
      rows = this.db
        .prepare(`SELECT * FROM anomalies ORDER BY detected_at DESC LIMIT ?`)
        .all(limit) as Array<Record<string, unknown>>;
    }

    return rows.map((row) => ({
      id: row.id as number,
      walletAddress: row.wallet_address as Address,
      txHash: row.tx_hash as string,
      anomalyType: row.anomaly_type as AnomalyRecord['anomalyType'],
      severity: row.severity as AnomalyRecord['severity'],
      details: JSON.parse(row.details as string),
      detectedAt: row.detected_at as number,
    }));
  }

  upsertBalance(record: BalanceRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO balances (wallet_address, asset, balance, updated_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(record.walletAddress.toLowerCase(), record.asset, record.balance, record.updatedAt);
  }

  getBalance(walletAddress: Address, asset: string): BalanceRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM balances WHERE wallet_address = ? AND asset = ?`)
      .get(walletAddress.toLowerCase(), asset) as Record<string, unknown> | undefined;
    if (!row) return null;

    return {
      walletAddress: row.wallet_address as Address,
      asset: row.asset as string,
      balance: row.balance as string,
      updatedAt: row.updated_at as number,
    };
  }

  getBalances(walletAddress?: Address): BalanceRecord[] {
    const rows = walletAddress
      ? (this.db
          .prepare(
            `SELECT * FROM balances
             WHERE wallet_address = ?
             ORDER BY updated_at DESC, asset ASC`
          )
          .all(walletAddress.toLowerCase()) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(`SELECT * FROM balances ORDER BY updated_at DESC, wallet_address ASC, asset ASC`)
          .all() as Array<Record<string, unknown>>);

    return rows.map((row) => ({
      walletAddress: row.wallet_address as Address,
      asset: row.asset as string,
      balance: row.balance as string,
      updatedAt: row.updated_at as number,
    }));
  }

  addWebhook(url: string, walletAddress: Address, thresholdEth: number): WebhookRecord {
    const createdAt = Date.now();
    const result = this.db
      .prepare(
        `INSERT INTO webhooks (url, wallet_address, threshold_eth, created_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(url, walletAddress.toLowerCase(), thresholdEth, createdAt);

    return {
      id: Number(result.lastInsertRowid),
      url,
      walletAddress: walletAddress.toLowerCase() as Address,
      thresholdEth,
      createdAt,
    };
  }

  deleteWebhook(id: number): boolean {
    const result = this.db.prepare(`DELETE FROM webhooks WHERE id = ?`).run(id);
    return result.changes > 0;
  }

  getWebhooks(walletAddress?: Address): WebhookRecord[] {
    const rows = walletAddress
      ? (this.db
          .prepare(
            `SELECT * FROM webhooks
             WHERE wallet_address = ?
             ORDER BY created_at DESC, id DESC`
          )
          .all(walletAddress.toLowerCase()) as Array<Record<string, unknown>>)
      : (this.db.prepare(`SELECT * FROM webhooks ORDER BY created_at DESC, id DESC`).all() as Array<
          Record<string, unknown>
        >);

    return rows.map((row) => ({
      id: row.id as number,
      url: row.url as string,
      walletAddress: row.wallet_address as Address,
      thresholdEth: row.threshold_eth as number,
      createdAt: row.created_at as number,
    }));
  }

  getMatchingWebhooks(walletAddresses: Address[], valueEth: number): WebhookRecord[] {
    if (walletAddresses.length === 0) return [];

    const uniqueAddresses = [...new Set(walletAddresses.map((address) => address.toLowerCase()))];
    const placeholders = uniqueAddresses.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT * FROM webhooks
         WHERE wallet_address IN (${placeholders}) AND threshold_eth <= ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(...uniqueAddresses, valueEth) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: row.id as number,
      url: row.url as string,
      walletAddress: row.wallet_address as Address,
      thresholdEth: row.threshold_eth as number,
      createdAt: row.created_at as number,
    }));
  }

  insertWebhookDelivery(record: Omit<WebhookDeliveryRecord, 'id'>): WebhookDeliveryRecord {
    const result = this.db
      .prepare(
        `INSERT INTO webhook_deliveries
         (webhook_id, webhook_url, wallet_address, tx_hash, event, status, error, delivered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.webhookId,
        record.webhookUrl,
        record.walletAddress.toLowerCase(),
        record.txHash,
        record.event,
        record.status,
        record.error,
        record.deliveredAt
      );

    return {
      ...record,
      id: Number(result.lastInsertRowid),
      walletAddress: record.walletAddress.toLowerCase() as Address,
    };
  }

  getWebhookDeliveries(walletAddress?: Address, limit = 50): WebhookDeliveryRecord[] {
    const rows = walletAddress
      ? (this.db
          .prepare(
            `SELECT * FROM webhook_deliveries
             WHERE wallet_address = ?
             ORDER BY delivered_at DESC, id DESC LIMIT ?`
          )
          .all(walletAddress.toLowerCase(), limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT * FROM webhook_deliveries
             ORDER BY delivered_at DESC, id DESC LIMIT ?`
          )
          .all(limit) as Array<Record<string, unknown>>);

    return rows.map((row) => ({
      id: row.id as number,
      webhookId: row.webhook_id as number,
      webhookUrl: row.webhook_url as string,
      walletAddress: row.wallet_address as Address,
      txHash: row.tx_hash as string,
      event: row.event as string,
      status: row.status as WebhookDeliveryRecord['status'],
      error: (row.error as string | null) ?? null,
      deliveredAt: row.delivered_at as number,
    }));
  }

  getLastIndexedBlock(): number {
    const row = this.getStateRow('last_block');
    return row ? parseInt(row.value, 10) : 0;
  }

  setLastIndexedBlock(blockNumber: number): void {
    this.setStateValue('last_block', blockNumber.toString());
    this.touchIndexerHeartbeat();
  }

  setIndexerStatus(status: IndexerRuntimeStatus, lastError?: string | null): void {
    this.setStateValue('indexer_status', status);
    this.setStateValue('indexer_updated_at', Date.now().toString());
    if (lastError !== undefined) {
      this.setStateValue('indexer_last_error', lastError ?? '');
    }
  }

  touchIndexerHeartbeat(): void {
    this.setStateValue('indexer_updated_at', Date.now().toString());
  }

  getIndexerHealth(): IndexerHealth {
    const status = (this.getStateValue('indexer_status') ?? 'stopped') as IndexerRuntimeStatus;
    const lastHeartbeatAtRaw = this.getStateValue('indexer_updated_at');
    const lastError = this.getStateValue('indexer_last_error') ?? '';

    return {
      status,
      lastSyncedBlock: this.getLastIndexedBlock(),
      lastHeartbeatAt: lastHeartbeatAtRaw ? parseInt(lastHeartbeatAtRaw, 10) : null,
      lastError: lastError || null,
      watchedWalletCount: this.getWallets().length,
    };
  }

  close(): void {
    this.db.close();
  }

  private rowToTx(row: Record<string, unknown>): TransactionRecord {
    return {
      hash: row.hash as string,
      blockNumber: row.block_number as number,
      timestamp: row.timestamp as number,
      fromAddress: row.from_address as Address,
      toAddress: row.to_address as Address | null,
      valueWei: row.value_wei as string,
      txType: row.tx_type as TransactionRecord['txType'],
      decodedData: row.decoded_data ? JSON.parse(row.decoded_data as string) : null,
      gasUsed: row.gas_used as number,
      status: row.status as 0 | 1,
      chainId: row.chain_id as number,
    };
  }

  private getStateRow(key: string): { value: string } | undefined {
    return this.db.prepare(`SELECT value FROM indexer_state WHERE key = ?`).get(key) as
      | { value: string }
      | undefined;
  }

  private getStateValue(key: string): string | null {
    return this.getStateRow(key)?.value ?? null;
  }

  private setStateValue(key: string, value: string): void {
    this.db
      .prepare(`INSERT OR REPLACE INTO indexer_state (key, value) VALUES (?, ?)`)
      .run(key, value);
  }
}
