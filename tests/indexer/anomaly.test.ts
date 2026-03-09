import { describe, it, expect } from '@jest/globals';
import { detectAnomalies } from '../../src/indexer/anomaly.js';
import type { TransactionRecord } from '../../src/indexer/types.js';
import type { Address } from '../../src/indexer/types.js';

const WALLET = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as Address;
const OTHER = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as Address;

const ETH = 10n ** 18n; // 1 ETH in wei

function makeTx(overrides: Partial<TransactionRecord> = {}): TransactionRecord {
  return {
    hash: '0xhash',
    blockNumber: 100,
    timestamp: 1000000,
    fromAddress: WALLET,
    toAddress: OTHER,
    valueWei: '0',
    txType: 'eth_transfer',
    decodedData: null,
    gasUsed: 21000,
    status: 1,
    chainId: 8453,
    ...overrides,
  };
}

describe('detectAnomalies', () => {
  const config = {
    velocityWindowBlocks: 10,
    velocityThresholdEth: 1.0,
    largeTransferThresholdPct: 50,
  };

  it('flags failed transactions', () => {
    const tx = makeTx({ status: 0 });
    const anomalies = detectAnomalies(tx, WALLET, [], ETH * 10n, config);
    const failed = anomalies.find((a) => a.anomalyType === 'failed_tx');
    expect(failed).toBeDefined();
    expect(failed!.severity).toBe('low');
    expect(failed!.walletAddress).toBe(WALLET);
    expect(failed!.txHash).toBe(tx.hash);
  });

  it('does not flag successful transactions as failed', () => {
    const tx = makeTx({ status: 1 });
    const anomalies = detectAnomalies(tx, WALLET, [], ETH * 10n, config);
    expect(anomalies.find((a) => a.anomalyType === 'failed_tx')).toBeUndefined();
  });

  it('flags large transfer >50% of balance as medium severity', () => {
    const balance = ETH * 2n; // 2 ETH
    const tx = makeTx({ valueWei: ETH.toString() }); // 1 ETH = 50%
    const anomalies = detectAnomalies(tx, WALLET, [], balance, config);
    const large = anomalies.find((a) => a.anomalyType === 'large_transfer');
    expect(large).toBeDefined();
    expect(large!.details.pctOfBalance).toBe(50);
  });

  it('flags >90% transfer as critical', () => {
    const balance = ETH * 1n; // 1 ETH
    const tx = makeTx({ valueWei: ((ETH * 95n) / 100n).toString() }); // 0.95 ETH = 95%
    const anomalies = detectAnomalies(tx, WALLET, [], balance, config);
    const large = anomalies.find((a) => a.anomalyType === 'large_transfer');
    expect(large).toBeDefined();
    expect(large!.severity).toBe('critical');
  });

  it('does not flag transfer below threshold', () => {
    const balance = ETH * 10n; // 10 ETH
    const tx = makeTx({ valueWei: ETH.toString() }); // 1 ETH = 10%
    const anomalies = detectAnomalies(tx, WALLET, [], balance, config);
    expect(anomalies.find((a) => a.anomalyType === 'large_transfer')).toBeUndefined();
  });

  it('does not flag large transfer for zero balance', () => {
    const tx = makeTx({ valueWei: ETH.toString() });
    const anomalies = detectAnomalies(tx, WALLET, [], 0n, config);
    expect(anomalies.find((a) => a.anomalyType === 'large_transfer')).toBeUndefined();
  });

  it('flags high velocity spend', () => {
    // 3 prior txs each 0.4 ETH + current 0.4 ETH = 1.6 ETH in window
    const priorTxs = [95, 96, 97].map((block) =>
      makeTx({ blockNumber: block, valueWei: ((ETH * 4n) / 10n).toString() })
    );
    const tx = makeTx({ blockNumber: 100, valueWei: ((ETH * 4n) / 10n).toString() });
    const anomalies = detectAnomalies(tx, WALLET, priorTxs, ETH * 100n, config);
    const velocity = anomalies.find((a) => a.anomalyType === 'high_velocity');
    expect(velocity).toBeDefined();
    expect(velocity!.details.totalOutflowEth).toBeGreaterThan(1.0);
  });

  it('does not flag velocity below threshold', () => {
    const tx = makeTx({ valueWei: (ETH / 10n).toString() }); // 0.1 ETH
    const anomalies = detectAnomalies(tx, WALLET, [], ETH * 100n, config);
    expect(anomalies.find((a) => a.anomalyType === 'high_velocity')).toBeUndefined();
  });

  it('only counts outgoing txs from watched wallet for velocity', () => {
    // Incoming txs should not count toward velocity
    const incomingTxs = [95, 96, 97].map((block) =>
      makeTx({
        blockNumber: block,
        fromAddress: OTHER, // from OTHER wallet, not ours
        toAddress: WALLET,
        valueWei: ETH.toString(),
      })
    );
    const tx = makeTx({ blockNumber: 100, valueWei: (ETH / 100n).toString() });
    const anomalies = detectAnomalies(tx, WALLET, incomingTxs, ETH * 10n, config);
    expect(anomalies.find((a) => a.anomalyType === 'high_velocity')).toBeUndefined();
  });
});
