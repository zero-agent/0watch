import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createApp } from '../../src/api/app.js';
import { IndexerDB } from '../../src/indexer/db.js';
import { detectAnomalies } from '../../src/indexer/anomaly.js';
import { decodeTransaction } from '../../src/indexer/decoder.js';
import { WebhookNotifier } from '../../src/indexer/notifier.js';
import { BlockWatcher } from '../../src/indexer/watcher.js';
import type { Address, IndexerConfig } from '../../src/indexer/types.js';
import {
  WALLET_A,
  WALLET_B,
  USDC_BASE,
  UNISWAP_V3_ROUTER,
  ETH_TRANSFER_TX,
  ERC20_TRANSFER_TX,
  ERC20_APPROVAL_TX,
  UNISWAP_V3_SWAP_TX,
  UNISWAP_UNIVERSAL_SWAP_TX,
  FAILED_TX,
  MOCK_BLOCK_17000000,
} from './fixtures/base-transactions.js';

const TEST_CONFIG: IndexerConfig = {
  chainId: 8453,
  rpcUrl: 'http://localhost:9999',
  dbPath: ':memory:',
  pollIntervalMs: 60000,
  velocityWindowBlocks: 10,
  velocityThresholdEth: 1.0,
  largeTransferThresholdPct: 50,
};

function makeDb(): IndexerDB {
  return new IndexerDB(':memory:');
}

async function req(
  app: ReturnType<typeof createApp>,
  method: string,
  path: string,
  body?: unknown
): Promise<Response> {
  const init: RequestInit = { method, headers: { 'Content-Type': 'application/json' } };
  if (body !== undefined) init.body = JSON.stringify(body);
  return app.request(path, init);
}

describe('decoder: real Base transaction fixtures', () => {
  it('decodes ETH transfer correctly', () => {
    const { txType, decodedData } = decodeTransaction(ETH_TRANSFER_TX);
    expect(txType).toBe('eth_transfer');
    expect(decodedData).not.toBeNull();
    const decoded = decodedData as { to: Address; value: bigint };
    expect(decoded.to).toBe(WALLET_B);
    expect(decoded.value).toBe(500000000000000000n);
  });

  it('decodes ERC20 transfer correctly', () => {
    const { txType, decodedData } = decodeTransaction(ERC20_TRANSFER_TX);
    expect(txType).toBe('erc20_transfer');
    const decoded = decodedData as { to: Address; value: bigint; tokenAddress: Address };
    expect(decoded.to.toLowerCase()).toBe(WALLET_B.toLowerCase());
    expect(decoded.value).toBe(100_000_000n);
    expect(decoded.tokenAddress.toLowerCase()).toBe(USDC_BASE.toLowerCase());
  });

  it('decodes ERC20 approval correctly', () => {
    const { txType, decodedData } = decodeTransaction(ERC20_APPROVAL_TX);
    expect(txType).toBe('erc20_approval');
    const decoded = decodedData as { spender: Address; value: bigint; tokenAddress: Address };
    expect(decoded.spender.toLowerCase()).toBe(UNISWAP_V3_ROUTER.toLowerCase());
    expect(decoded.value).toBe(2n ** 256n - 1n);
    expect(decoded.tokenAddress.toLowerCase()).toBe(USDC_BASE.toLowerCase());
  });

  it('decodes Uniswap fixtures as swaps', () => {
    expect(decodeTransaction(UNISWAP_V3_SWAP_TX).txType).toBe('uniswap_swap');
    expect(decodeTransaction(UNISWAP_UNIVERSAL_SWAP_TX).txType).toBe('uniswap_swap');
  });
});

describe('anomaly detection', () => {
  let db: IndexerDB;

  beforeEach(() => {
    db = makeDb();
    db.addWallet(WALLET_A, 'test');
  });

  it('detects and stores failed transaction anomalies', () => {
    const { txType, decodedData } = decodeTransaction(FAILED_TX);
    const tx = {
      hash: FAILED_TX.hash,
      blockNumber: 17000001,
      timestamp: 1700000001,
      fromAddress: FAILED_TX.from,
      toAddress: FAILED_TX.to,
      valueWei: '0',
      txType,
      decodedData,
      gasUsed: 25000,
      status: 0 as const,
      chainId: 8453,
    };
    db.insertTransaction(tx);

    const anomalies = detectAnomalies(tx, WALLET_A, [], 10n ** 19n, {
      velocityWindowBlocks: 10,
      velocityThresholdEth: 1.0,
      largeTransferThresholdPct: 50,
    });
    expect(anomalies).toHaveLength(1);

    const id = db.insertAnomaly(anomalies[0]);
    expect(id).toBeGreaterThan(0);
    expect(db.getAnomalies(WALLET_A)[0].anomalyType).toBe('failed_tx');
  });
});

describe('BlockWatcher integration', () => {
  it('indexes watched transactions from a mocked block', async () => {
    const db = makeDb();
    db.addWallet(WALLET_A, 'test');
    db.setLastIndexedBlock(16999999);

    const mockReceipts: Record<string, { gasUsed: bigint; status: 'success' | 'reverted' }> = {
      [ETH_TRANSFER_TX.hash]: { gasUsed: 21000n, status: 'success' },
      [ERC20_TRANSFER_TX.hash]: { gasUsed: 65000n, status: 'success' },
      [ERC20_APPROVAL_TX.hash]: { gasUsed: 46000n, status: 'success' },
      [UNISWAP_V3_SWAP_TX.hash]: { gasUsed: 130000n, status: 'success' },
    };

    const mockClient = {
      getBlockNumber: jest.fn<() => Promise<bigint>>().mockResolvedValue(17000000n),
      getBlock: jest
        .fn<() => Promise<typeof MOCK_BLOCK_17000000>>()
        .mockResolvedValue(MOCK_BLOCK_17000000),
      getTransactionReceipt: jest.fn<
        (args: { hash: string }) => Promise<{ gasUsed: bigint; status: 'success' | 'reverted' }>
      >(({ hash }: { hash: string }) =>
        Promise.resolve(mockReceipts[hash] ?? { gasUsed: 21000n, status: 'success' })
      ),
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n),
    };

    const watcher = new BlockWatcher(TEST_CONFIG, db, mockClient as never);
    watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await watcher.stop();

    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs.length).toBeGreaterThanOrEqual(4);
    expect(db.getLastIndexedBlock()).toBe(17000000);
  });

  it('resumes from the last checkpoint after restart', async () => {
    const db = makeDb();
    db.addWallet(WALLET_A, 'test');
    db.setLastIndexedBlock(16999999);

    const firstClient = {
      getBlockNumber: jest.fn<() => Promise<bigint>>().mockResolvedValue(17000001n),
      getBlock: jest
        .fn<(args: { blockNumber: bigint }) => Promise<typeof MOCK_BLOCK_17000000>>()
        .mockImplementation(({ blockNumber }: { blockNumber: bigint }) => {
          if (blockNumber === 17000000n) {
            return Promise.resolve(MOCK_BLOCK_17000000);
          }
          return Promise.reject(new Error('rpc failed on second block'));
        }),
      getTransactionReceipt: jest.fn<() => Promise<{ gasUsed: bigint; status: 'success' }>>(() =>
        Promise.resolve({ gasUsed: 21000n, status: 'success' })
      ),
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n),
    };

    const firstWatcher = new BlockWatcher(TEST_CONFIG, db, firstClient as never);
    firstWatcher.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await firstWatcher.stop();
    expect(db.getLastIndexedBlock()).toBe(17000000);

    const secondClient = {
      getBlockNumber: jest.fn<() => Promise<bigint>>().mockResolvedValue(17000001n),
      getBlock: jest
        .fn<(args: { blockNumber: bigint }) => Promise<typeof MOCK_BLOCK_17000000>>()
        .mockResolvedValue(MOCK_BLOCK_17000000),
      getTransactionReceipt: jest.fn<() => Promise<{ gasUsed: bigint; status: 'success' }>>(() =>
        Promise.resolve({ gasUsed: 21000n, status: 'success' })
      ),
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n),
    };

    const secondWatcher = new BlockWatcher(TEST_CONFIG, db, secondClient as never);
    secondWatcher.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await secondWatcher.stop();

    expect(secondClient.getBlock).toHaveBeenCalledWith({
      blockNumber: 17000001n,
      includeTransactions: true,
    });
    expect(db.getLastIndexedBlock()).toBe(17000001);
  });

  it('configures alerting through the API and records webhook deliveries end to end', async () => {
    const db = makeDb();
    const app = createApp(db);

    expect(
      (await req(app, 'POST', '/api/wallets', { address: WALLET_A, label: 'treasury' })).status
    ).toBe(201);
    expect(
      (
        await req(app, 'POST', '/api/webhooks', {
          url: 'https://example.com/hook',
          wallet_address: WALLET_A,
          threshold_eth: 0.4,
        })
      ).status
    ).toBe(201);

    db.setLastIndexedBlock(16999999);

    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
    } as Response);
    const mockClient = {
      getBlockNumber: jest.fn<() => Promise<bigint>>().mockResolvedValue(17000000n),
      getBlock: jest
        .fn<() => Promise<typeof MOCK_BLOCK_17000000>>()
        .mockResolvedValue(MOCK_BLOCK_17000000),
      getTransactionReceipt: jest.fn<() => Promise<{ gasUsed: bigint; status: 'success' }>>(() =>
        Promise.resolve({ gasUsed: 21000n, status: 'success' })
      ),
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n),
    };

    const notifier = new WebhookNotifier(db, { fetchFn, sleep: async () => undefined });
    const watcher = new BlockWatcher(TEST_CONFIG, db, mockClient as never, notifier);
    watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await watcher.stop();

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const deliveriesRes = await req(app, 'GET', `/api/deliveries?wallet=${WALLET_A}`);
    expect(deliveriesRes.status).toBe(200);
    const deliveriesJson = (await deliveriesRes.json()) as {
      count: number;
      deliveries: Array<{ webhookUrl: string; txHash: string; status: string }>;
    };
    expect(deliveriesJson.count).toBe(1);
    expect(deliveriesJson.deliveries[0]).toEqual(
      expect.objectContaining({
        webhookUrl: 'https://example.com/hook',
        txHash: ETH_TRANSFER_TX.hash,
        status: 'delivered',
      })
    );
  });
});
