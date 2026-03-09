/**
 * Integration tests for the 0watch indexer.
 * Uses recorded fixtures and an in-memory SQLite database — no live RPC calls.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { IndexerDB } from '../../src/indexer/db.js';
import { BlockWatcher } from '../../src/indexer/watcher.js';
import { decodeTransaction } from '../../src/indexer/decoder.js';
import { detectAnomalies } from '../../src/indexer/anomaly.js';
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
  rpcUrl: 'http://localhost:9999', // never actually called in these tests
  dbPath: ':memory:',
  pollIntervalMs: 60000,
  velocityWindowBlocks: 10,
  velocityThresholdEth: 1.0,
  largeTransferThresholdPct: 50,
};

function makeDb(): IndexerDB {
  return new IndexerDB(':memory:');
}

// ── Decoder integration ────────────────────────────────────────────────────

describe('decoder: real Base transaction fixtures', () => {
  it('decodes ETH transfer correctly', () => {
    const { txType, decodedData } = decodeTransaction(ETH_TRANSFER_TX);
    expect(txType).toBe('eth_transfer');
    expect(decodedData).not.toBeNull();
    const d = decodedData as { to: Address; value: bigint };
    expect(d.to).toBe(WALLET_B);
    expect(d.value).toBe(500000000000000000n);
  });

  it('decodes ERC20 transfer correctly', () => {
    const { txType, decodedData } = decodeTransaction(ERC20_TRANSFER_TX);
    expect(txType).toBe('erc20_transfer');
    const d = decodedData as { to: Address; value: bigint; tokenAddress: Address };
    expect(d.to.toLowerCase()).toBe(WALLET_B.toLowerCase());
    expect(d.value).toBe(100_000_000n);
    expect(d.tokenAddress.toLowerCase()).toBe(USDC_BASE.toLowerCase());
  });

  it('decodes ERC20 approval correctly', () => {
    const { txType, decodedData } = decodeTransaction(ERC20_APPROVAL_TX);
    expect(txType).toBe('erc20_approval');
    const d = decodedData as { spender: Address; value: bigint; tokenAddress: Address };
    expect(d.spender.toLowerCase()).toBe(UNISWAP_V3_ROUTER.toLowerCase());
    expect(d.value).toBe(2n ** 256n - 1n); // max uint256
    expect(d.tokenAddress.toLowerCase()).toBe(USDC_BASE.toLowerCase());
  });

  it('decodes Uniswap V3 exactInputSingle as swap', () => {
    const { txType, decodedData } = decodeTransaction(UNISWAP_V3_SWAP_TX);
    expect(txType).toBe('uniswap_swap');
    const d = decodedData as { router: Address };
    expect(d.router.toLowerCase()).toBe(UNISWAP_V3_ROUTER.toLowerCase());
  });

  it('decodes Uniswap Universal Router execute as swap', () => {
    const { txType } = decodeTransaction(UNISWAP_UNIVERSAL_SWAP_TX);
    expect(txType).toBe('uniswap_swap');
  });
});

// ── DB + decoder pipeline ─────────────────────────────────────────────────

describe('IndexerDB: store and retrieve decoded transactions', () => {
  let db: IndexerDB;

  beforeEach(() => {
    db = makeDb();
    db.addWallet(WALLET_A, 'test wallet');
  });

  it('stores and retrieves an ETH transfer', () => {
    const { txType, decodedData } = decodeTransaction(ETH_TRANSFER_TX);
    db.insertTransaction({
      hash: ETH_TRANSFER_TX.hash,
      blockNumber: 17000000,
      timestamp: 1700000000,
      fromAddress: ETH_TRANSFER_TX.from,
      toAddress: ETH_TRANSFER_TX.to,
      valueWei: ETH_TRANSFER_TX.value.toString(),
      txType,
      decodedData,
      gasUsed: 21000,
      status: 1,
      chainId: 8453,
    });

    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs).toHaveLength(1);
    expect(txs[0].txType).toBe('eth_transfer');
    expect(txs[0].hash).toBe(ETH_TRANSFER_TX.hash);
    expect(txs[0].valueWei).toBe('500000000000000000');
  });

  it('stores and retrieves all four transaction types', () => {
    const fixtures = [ETH_TRANSFER_TX, ERC20_TRANSFER_TX, ERC20_APPROVAL_TX, UNISWAP_V3_SWAP_TX];
    const expectedTypes = ['eth_transfer', 'erc20_transfer', 'erc20_approval', 'uniswap_swap'];

    fixtures.forEach((rawTx, i) => {
      const { txType, decodedData } = decodeTransaction(rawTx);
      expect(txType).toBe(expectedTypes[i]);
      db.insertTransaction({
        hash: rawTx.hash,
        blockNumber: 17000000 + i,
        timestamp: 1700000000 + i,
        fromAddress: rawTx.from,
        toAddress: rawTx.to,
        valueWei: rawTx.value.toString(),
        txType,
        decodedData,
        gasUsed: 50000,
        status: 1,
        chainId: 8453,
      });
    });

    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs).toHaveLength(4);

    const types = new Set(txs.map((t) => t.txType));
    expect(types).toContain('eth_transfer');
    expect(types).toContain('erc20_transfer');
    expect(types).toContain('erc20_approval');
    expect(types).toContain('uniswap_swap');
  });

  it('persists decoded ERC20 transfer data through JSON round-trip', () => {
    const { txType, decodedData } = decodeTransaction(ERC20_TRANSFER_TX);
    db.insertTransaction({
      hash: ERC20_TRANSFER_TX.hash,
      blockNumber: 17000000,
      timestamp: 1700000000,
      fromAddress: ERC20_TRANSFER_TX.from,
      toAddress: ERC20_TRANSFER_TX.to,
      valueWei: '0',
      txType,
      decodedData,
      gasUsed: 65000,
      status: 1,
      chainId: 8453,
    });

    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs).toHaveLength(1);
    expect(txs[0].decodedData).not.toBeNull();
    const d = txs[0].decodedData as { to: string; value: unknown };
    expect(d.to.toLowerCase()).toBe(WALLET_B.toLowerCase());
  });
});

// ── Anomaly detection pipeline ────────────────────────────────────────────

describe('anomaly detection: full pipeline with DB', () => {
  let db: IndexerDB;

  beforeEach(() => {
    db = makeDb();
    db.addWallet(WALLET_A, 'test');
  });

  it('detects and stores a failed transaction anomaly', () => {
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
    expect(anomalies[0].anomalyType).toBe('failed_tx');

    const id = db.insertAnomaly(anomalies[0]);
    expect(id).toBeGreaterThan(0);

    const stored = db.getAnomalies(WALLET_A);
    expect(stored).toHaveLength(1);
    expect(stored[0].txHash).toBe(FAILED_TX.hash);
    expect(stored[0].anomalyType).toBe('failed_tx');
  });

  it('detects large transfer and stores anomaly', () => {
    const balance = 10n ** 18n; // 1 ETH
    const tx = {
      hash: ETH_TRANSFER_TX.hash,
      blockNumber: 17000000,
      timestamp: 1700000000,
      fromAddress: WALLET_A,
      toAddress: WALLET_B,
      valueWei: (9n * 10n ** 17n).toString(), // 0.9 ETH = 90%
      txType: 'eth_transfer' as const,
      decodedData: null,
      gasUsed: 21000,
      status: 1 as const,
      chainId: 8453,
    };
    db.insertTransaction(tx);

    const anomalies = detectAnomalies(tx, WALLET_A, [], balance, {
      velocityWindowBlocks: 10,
      velocityThresholdEth: 1.0,
      largeTransferThresholdPct: 50,
    });

    const large = anomalies.find((a) => a.anomalyType === 'large_transfer');
    expect(large).toBeDefined();
    expect(large!.severity).toBe('critical'); // 90% >= 90 threshold

    db.insertAnomaly(large!);
    const stored = db.getAnomalies(WALLET_A);
    expect(stored[0].details.pctOfBalance).toBe(90);
  });
});

// ── BlockWatcher with mocked RPC ──────────────────────────────────────────

describe('BlockWatcher: processes block with mocked RPC', () => {
  it('indexes all four transaction types from a mocked block', async () => {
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
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n), // 5 ETH
    };

    const watcher = new BlockWatcher(TEST_CONFIG, db, mockClient as never);
    watcher.start();

    // Wait for one poll cycle
    await new Promise((r) => setTimeout(r, 50));
    watcher.stop();

    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs.length).toBeGreaterThanOrEqual(4);

    const types = new Set(txs.map((t) => t.txType));
    expect(types).toContain('eth_transfer');
    expect(types).toContain('erc20_transfer');
    expect(types).toContain('erc20_approval');
    expect(types).toContain('uniswap_swap');

    expect(db.getLastIndexedBlock()).toBe(17000000);
  });

  it('continues polling after RPC getBlockNumber failure', async () => {
    const db = makeDb();
    db.addWallet(WALLET_A, 'test');

    let callCount = 0;
    const mockClient = {
      getBlockNumber: jest.fn<() => Promise<bigint>>().mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.reject(new Error('Network error'));
        return Promise.resolve(17000000n);
      }),
      getBlock: jest
        .fn<() => Promise<typeof MOCK_BLOCK_17000000>>()
        .mockResolvedValue(MOCK_BLOCK_17000000),
      getTransactionReceipt: jest.fn<() => Promise<{ gasUsed: bigint; status: 'success' }>>(() =>
        Promise.resolve({ gasUsed: 21000n, status: 'success' })
      ),
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n),
    };

    const config = { ...TEST_CONFIG, pollIntervalMs: 20 };
    const watcher = new BlockWatcher(config, db, mockClient as never);
    watcher.start();

    // Wait for two poll cycles
    await new Promise((r) => setTimeout(r, 100));
    watcher.stop();

    // Should have recovered — getBlockNumber called at least twice
    expect(mockClient.getBlockNumber.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('continues processing remaining txs when one tx receipt fetch fails', async () => {
    const db = makeDb();
    db.addWallet(WALLET_A, 'test');
    db.setLastIndexedBlock(16999999);

    const mockClient = {
      getBlockNumber: jest.fn<() => Promise<bigint>>().mockResolvedValue(17000000n),
      getBlock: jest
        .fn<() => Promise<typeof MOCK_BLOCK_17000000>>()
        .mockResolvedValue(MOCK_BLOCK_17000000),
      getTransactionReceipt: jest.fn<
        (args: { hash: `0x${string}` }) => Promise<{ gasUsed: bigint; status: 'success' }>
      >(({ hash }: { hash: `0x${string}` }) => {
        // Fail on the first tx (ETH transfer) only
        if (hash === ETH_TRANSFER_TX.hash) {
          return Promise.reject(new Error('receipt not found'));
        }
        return Promise.resolve({ gasUsed: 50000n, status: 'success' });
      }),
      getBalance: jest.fn<() => Promise<bigint>>().mockResolvedValue(5n * 10n ** 18n),
    };

    const watcher = new BlockWatcher(TEST_CONFIG, db, mockClient as never);
    watcher.start();

    await new Promise((r) => setTimeout(r, 50));
    watcher.stop();

    // Remaining 3 txs should still be indexed despite the first failing
    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs.length).toBeGreaterThanOrEqual(3);
    // ETH transfer should NOT be stored (it failed)
    expect(txs.find((t) => t.hash === ETH_TRANSFER_TX.hash)).toBeUndefined();
  });

  it('handles rate limit errors gracefully without crashing', async () => {
    const db = makeDb();
    db.addWallet(WALLET_A, 'test');

    const mockClient = {
      getBlockNumber: jest
        .fn<() => Promise<bigint>>()
        .mockRejectedValue(new Error('429: Too Many Requests')),
      getBlock: jest.fn(),
      getTransactionReceipt: jest.fn(),
      getBalance: jest.fn(),
    };

    const config = { ...TEST_CONFIG, pollIntervalMs: 20 };
    const watcher = new BlockWatcher(config, db, mockClient as never);

    // Should not throw
    expect(() => watcher.start()).not.toThrow();
    await new Promise((r) => setTimeout(r, 60));
    watcher.stop();

    // DB state should be unchanged (no blocks processed)
    expect(db.getLastIndexedBlock()).toBe(0);
  });
});

// ── DB state management ───────────────────────────────────────────────────

describe('IndexerDB: state management', () => {
  it('tracks last indexed block correctly', () => {
    const db = makeDb();
    expect(db.getLastIndexedBlock()).toBe(0);
    db.setLastIndexedBlock(17000000);
    expect(db.getLastIndexedBlock()).toBe(17000000);
    db.setLastIndexedBlock(17000500);
    expect(db.getLastIndexedBlock()).toBe(17000500);
  });

  it('deduplicates transactions on reinsertion', () => {
    const db = makeDb();
    db.addWallet(WALLET_A);

    const tx = {
      hash: ETH_TRANSFER_TX.hash,
      blockNumber: 17000000,
      timestamp: 1700000000,
      fromAddress: WALLET_A,
      toAddress: WALLET_B,
      valueWei: '500000000000000000',
      txType: 'eth_transfer' as const,
      decodedData: null,
      gasUsed: 21000,
      status: 1 as const,
      chainId: 8453,
    };

    db.insertTransaction(tx);
    db.insertTransaction(tx); // duplicate

    const txs = db.getTransactionsForWallet(WALLET_A);
    expect(txs).toHaveLength(1); // INSERT OR IGNORE should deduplicate
  });

  it('tracks wallet registry', () => {
    const db = makeDb();
    expect(db.getWallets()).toHaveLength(0);

    db.addWallet(WALLET_A, 'wallet-a');
    db.addWallet(WALLET_B, 'wallet-b');
    expect(db.getWallets()).toHaveLength(2);

    db.removeWallet(WALLET_A);
    expect(db.getWallets()).toHaveLength(1);
    expect(db.getWallets()[0].address).toBe(WALLET_B.toLowerCase());
  });

  it('stores and retrieves balance records', () => {
    const db = makeDb();
    db.upsertBalance({
      walletAddress: WALLET_A,
      asset: 'ETH',
      balance: '5000000000000000000',
      updatedAt: Date.now(),
    });

    const record = db.getBalance(WALLET_A, 'ETH');
    expect(record).not.toBeNull();
    expect(record!.balance).toBe('5000000000000000000');
  });
});
