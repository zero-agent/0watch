import { createPublicClient, http, formatEther } from 'viem';
import { base } from 'viem/chains';
import type { Address, TransactionRecord, IndexerConfig } from './types.js';
import { decodeTransaction } from './decoder.js';
import { detectAnomalies } from './anomaly.js';
import { IndexerDB } from './db.js';
import { WebhookNotifier } from './notifier.js';
import { createLogger } from '../shared/logger.js';

const CHAIN_MAP: Record<number, Parameters<typeof createPublicClient>[0]['chain']> = {
  8453: base,
};

export type ViemPublicClient = ReturnType<typeof createPublicClient>;

const logger = createLogger('0watch-indexer');

export class BlockWatcher {
  private client: ViemPublicClient;
  private db: IndexerDB;
  private config: IndexerConfig;
  private notifier: WebhookNotifier;
  private running = false;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private activePoll: Promise<void> | null = null;

  constructor(
    config: IndexerConfig,
    db: IndexerDB,
    client?: ViemPublicClient,
    notifier?: WebhookNotifier
  ) {
    this.config = config;
    this.db = db;
    this.notifier = notifier ?? new WebhookNotifier(db);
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
    this.activePoll = this.poll();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    await this.activePoll;
  }

  private schedule(): void {
    if (!this.running) return;
    this.pollTimer = setTimeout(() => {
      this.activePoll = this.poll();
    }, this.config.pollIntervalMs);
  }

  private async poll(): Promise<void> {
    try {
      this.db.touchIndexerHeartbeat();
      await this.indexNewBlocks();
    } catch (err) {
      this.db.setIndexerStatus('error', err instanceof Error ? err.message : String(err));
      logger.error('poll error', { error: err });
    } finally {
      this.schedule();
      this.activePoll = null;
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
        logger.warn('rpc rate limited, backing off');
      } else {
        logger.error('failed to get block number', { error: err });
      }
      this.db.setIndexerStatus('running', msg);
      return;
    }

    const lastIndexed = this.db.getLastIndexedBlock();
    if (latestBlock <= BigInt(lastIndexed)) return;

    const fromBlock = lastIndexed === 0 ? latestBlock : BigInt(lastIndexed + 1);
    const toBlock = latestBlock;

    logger.info('indexing blocks', {
      fromBlock: Number(fromBlock),
      toBlock: Number(toBlock),
      watchedWalletCount: wallets.length,
    });

    const watchedAddresses = new Set(wallets.map((wallet) => wallet.address.toLowerCase()));

    let lastSuccessfulBlock = lastIndexed;
    for (let blockNum = fromBlock; blockNum <= toBlock; blockNum++) {
      try {
        await this.processBlock(blockNum, watchedAddresses);
        lastSuccessfulBlock = Number(blockNum);
      } catch (err) {
        this.db.setIndexerStatus(
          'error',
          `failed to process block ${blockNum}: ${err instanceof Error ? err.message : String(err)}`
        );
        logger.error('failed to process block', { blockNumber: Number(blockNum), error: err });
        if (lastSuccessfulBlock > lastIndexed) {
          this.db.setLastIndexedBlock(lastSuccessfulBlock);
        }
        return;
      }
    }

    this.db.setLastIndexedBlock(Number(toBlock));
    this.db.setIndexerStatus('running', null);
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
        await this.notifier.notifyTransaction(tx);
        processedCount++;

        for (const walletAddr of [rawTx.from, rawTx.to].filter(Boolean) as string[]) {
          if (!watchedAddresses.has(walletAddr.toLowerCase())) continue;
          const address = walletAddr as Address;

          try {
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
              logger.warn('anomaly detected', {
                anomalyId: id,
                severity: anomaly.severity,
                anomalyType: anomaly.anomalyType,
                address,
                txHash: tx.hash,
              });
            }
          } catch (anomalyErr) {
            logger.error('anomaly detection failed', {
              address,
              txHash: rawTx.hash,
              error: anomalyErr,
            });
          }
        }
      } catch (txErr) {
        logger.error('failed to process transaction', {
          blockNumber: Number(blockNumber),
          txHash: rawTx.hash,
          error: txErr,
        });
      }
    }

    logger.info('block processed', {
      blockNumber: Number(blockNumber),
      processedCount,
      relevantTransactionCount: relevantTxs.length,
      totalValueEth: formatEther(
        block.transactions.reduce((sum, tx) => sum + (typeof tx === 'object' ? tx.value : 0n), 0n)
      ),
    });
  }
}
