import { createPublicClient, http, formatEther } from 'viem';
import { base } from 'viem/chains';
import type { Address, TransactionRecord, IndexerConfig } from './types.js';
import { decodeTransaction } from './decoder.js';
import { detectAnomalies } from './anomaly.js';
import { IndexerDB } from './db.js';

const CHAIN_MAP: Record<number, Parameters<typeof createPublicClient>[0]['chain']> = {
  8453: base,
};

export type ViemPublicClient = ReturnType<typeof createPublicClient>;

export class BlockWatcher {
  private client: ViemPublicClient;
  private db: IndexerDB;
  private config: IndexerConfig;
  private running = false;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: IndexerConfig, db: IndexerDB, client?: ViemPublicClient) {
    this.config = config;
    this.db = db;
    if (client) {
      this.client = client;
    } else {
      const chain = CHAIN_MAP[config.chainId];
      if (!chain) {
        throw new Error(
          `Unsupported chainId: ${config.chainId}. Supported: ${Object.keys(CHAIN_MAP).join(', ')}`
        );
      }
      this.client = createPublicClient({
        chain,
        transport: http(config.rpcUrl),
      });
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private schedule(): void {
    if (!this.running) return;
    this.pollTimer = setTimeout(() => {
      void this.poll();
    }, this.config.pollIntervalMs);
  }

  private async poll(): Promise<void> {
    try {
      await this.indexNewBlocks();
    } catch (err) {
      console.error('[watcher] poll error:', err);
    } finally {
      this.schedule();
    }
  }

  private async indexNewBlocks(): Promise<void> {
    const wallets = this.db.getWallets();
    if (wallets.length === 0) return;

    let latestBlock: bigint;
    try {
      latestBlock = await this.client.getBlockNumber();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('429') || msg.toLowerCase().includes('rate limit')) {
        console.warn('[watcher] RPC rate limited, backing off');
      } else {
        console.error('[watcher] failed to get block number:', err);
      }
      return;
    }

    const lastIndexed = this.db.getLastIndexedBlock();

    if (latestBlock <= BigInt(lastIndexed)) return;

    const fromBlock = lastIndexed === 0 ? latestBlock : BigInt(lastIndexed + 1);
    const toBlock = latestBlock;

    console.log(`[watcher] indexing blocks ${fromBlock}–${toBlock} (${wallets.length} wallets)`);

    const watchedAddresses = new Set(wallets.map((w) => w.address.toLowerCase()));

    let lastSuccessfulBlock = lastIndexed;
    for (let blockNum = fromBlock; blockNum <= toBlock; blockNum++) {
      try {
        await this.processBlock(blockNum, watchedAddresses);
        lastSuccessfulBlock = Number(blockNum);
      } catch (err) {
        console.error(`[watcher] failed to process block ${blockNum}:`, err);
        // Save progress up to the last successful block and stop this sweep
        if (lastSuccessfulBlock > lastIndexed) {
          this.db.setLastIndexedBlock(lastSuccessfulBlock);
        }
        return;
      }
    }

    this.db.setLastIndexedBlock(Number(toBlock));
  }

  private async processBlock(blockNumber: bigint, watchedAddresses: Set<string>): Promise<void> {
    const block = await this.client.getBlock({
      blockNumber,
      includeTransactions: true,
    });

    const relevantTxs = block.transactions.filter(
      (tx) =>
        typeof tx === 'object' &&
        (watchedAddresses.has(tx.from.toLowerCase()) ||
          (tx.to && watchedAddresses.has(tx.to.toLowerCase())))
    );

    if (relevantTxs.length === 0) return;

    let processedCount = 0;
    for (const rawTx of relevantTxs) {
      if (typeof rawTx !== 'object') continue;

      try {
        const receipt = await this.client.getTransactionReceipt({
          hash: rawTx.hash,
        });

        const { txType, decodedData } = decodeTransaction({
          hash: rawTx.hash,
          from: rawTx.from as Address,
          to: rawTx.to as Address | null,
          value: rawTx.value,
          input: rawTx.input,
        });

        const tx: TransactionRecord = {
          hash: rawTx.hash,
          blockNumber: Number(blockNumber),
          timestamp: Number(block.timestamp),
          fromAddress: rawTx.from as Address,
          toAddress: rawTx.to as Address | null,
          valueWei: rawTx.value.toString(),
          txType,
          decodedData,
          gasUsed: Number(receipt.gasUsed),
          status: receipt.status === 'success' ? 1 : 0,
          chainId: this.config.chainId,
        };

        this.db.insertTransaction(tx);
        processedCount++;

        // Run anomaly detection for watched wallets
        for (const walletAddr of [rawTx.from, rawTx.to].filter(Boolean) as string[]) {
          if (!watchedAddresses.has(walletAddr.toLowerCase())) continue;
          const address = walletAddr as Address;

          try {
            // Fetch and cache current balance
            const balanceWei = await this.client.getBalance({ address });
            this.db.upsertBalance({
              walletAddress: address,
              asset: 'ETH',
              balance: balanceWei.toString(),
              updatedAt: Date.now(),
            });

            const recentTxs = this.db.getTransactionsSince(
              address,
              Number(blockNumber) - this.config.velocityWindowBlocks
            );

            const anomalies = detectAnomalies(tx, address, recentTxs, balanceWei, {
              velocityWindowBlocks: this.config.velocityWindowBlocks,
              velocityThresholdEth: this.config.velocityThresholdEth,
              largeTransferThresholdPct: this.config.largeTransferThresholdPct,
            });

            for (const anomaly of anomalies) {
              const id = this.db.insertAnomaly(anomaly);
              console.warn(
                `[anomaly] ${anomaly.severity.toUpperCase()} ${anomaly.anomalyType} ` +
                  `on ${address} tx=${tx.hash.slice(0, 10)}... (id=${id})`
              );
            }
          } catch (anomalyErr) {
            console.error(
              `[watcher] anomaly detection failed for ${address} tx=${rawTx.hash.slice(0, 10)}...:`,
              anomalyErr
            );
          }
        }
      } catch (txErr) {
        console.error(
          `[watcher] failed to process tx ${rawTx.hash.slice(0, 10)}... in block ${blockNumber}:`,
          txErr
        );
        // Continue to next transaction
      }
    }

    console.log(
      `[watcher] block ${blockNumber}: ` +
        `processed ${processedCount}/${relevantTxs.length} relevant tx(s) ` +
        `(${formatEther(block.transactions.reduce((s, t) => s + (typeof t === 'object' ? t.value : 0n), 0n))} ETH total in block)`
    );
  }
}
