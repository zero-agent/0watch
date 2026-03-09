import Database from 'better-sqlite3';
import type { Database as DB } from 'better-sqlite3';
import type {
  Address,
  WalletRecord,
  TransactionRecord,
  AnomalyRecord,
  BalanceRecord,
} from './types.js';

export class IndexerDB {
  private db: DB;

  constructor(dbPath: string) {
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
    return rows.map((r) => ({
      address: r.address as Address,
      label: r.label,
      addedAt: r.added_at,
    }));
  }

  isWatched(address: Address): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM wallets WHERE address = ?`)
      .get(address.toLowerCase());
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
          ? JSON.stringify(tx.decodedData, (_key, val) =>
              typeof val === 'bigint' ? val.toString() : val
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
    return rows.map(this.rowToTx);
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
    return rows.map(this.rowToTx);
  }

  private rowToTx(r: Record<string, unknown>): TransactionRecord {
    return {
      hash: r.hash as string,
      blockNumber: r.block_number as number,
      timestamp: r.timestamp as number,
      fromAddress: r.from_address as Address,
      toAddress: r.to_address as Address | null,
      valueWei: r.value_wei as string,
      txType: r.tx_type as TransactionRecord['txType'],
      decodedData: r.decoded_data ? JSON.parse(r.decoded_data as string) : null,
      gasUsed: r.gas_used as number,
      status: r.status as 0 | 1,
      chainId: r.chain_id as number,
    };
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
    return rows.map((r) => ({
      id: r.id as number,
      walletAddress: r.wallet_address as Address,
      txHash: r.tx_hash as string,
      anomalyType: r.anomaly_type as AnomalyRecord['anomalyType'],
      severity: r.severity as AnomalyRecord['severity'],
      details: JSON.parse(r.details as string),
      detectedAt: r.detected_at as number,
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

  getLastIndexedBlock(): number {
    const row = this.db
      .prepare(`SELECT value FROM indexer_state WHERE key = 'last_block'`)
      .get() as { value: string } | undefined;
    return row ? parseInt(row.value, 10) : 0;
  }

  setLastIndexedBlock(blockNumber: number): void {
    this.db
      .prepare(`INSERT OR REPLACE INTO indexer_state (key, value) VALUES ('last_block', ?)`)
      .run(blockNumber.toString());
  }

  close(): void {
    this.db.close();
  }
}
