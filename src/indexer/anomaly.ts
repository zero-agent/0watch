import type { Address, TransactionRecord, AnomalyRecord, Severity } from './types.js';

const ETH_DECIMALS = 18n;
const ETH_SCALE = 10n ** ETH_DECIMALS;

function weiToEth(wei: bigint): number {
  return Number((wei * 10000n) / ETH_SCALE) / 10000;
}

export interface AnomalyDetectorConfig {
  velocityWindowBlocks: number;
  velocityThresholdEth: number;
  largeTransferThresholdPct: number;
}

const DEFAULT_CONFIG: AnomalyDetectorConfig = {
  velocityWindowBlocks: 10,
  velocityThresholdEth: 1.0,
  largeTransferThresholdPct: 50,
};

function severityFromPct(pct: number): Severity {
  if (pct >= 90) return 'critical';
  if (pct >= 75) return 'high';
  if (pct >= 50) return 'medium';
  return 'low';
}

function severityFromVelocity(ethAmount: number, threshold: number): Severity {
  const ratio = ethAmount / threshold;
  if (ratio >= 10) return 'critical';
  if (ratio >= 5) return 'high';
  if (ratio >= 2) return 'medium';
  return 'low';
}

export function detectAnomalies(
  tx: TransactionRecord,
  walletAddress: Address,
  recentTxs: TransactionRecord[],
  ethBalance: bigint,
  config: AnomalyDetectorConfig = DEFAULT_CONFIG
): AnomalyRecord[] {
  const anomalies: AnomalyRecord[] = [];
  const now = Date.now();

  // 1. Failed transaction
  if (tx.status === 0) {
    anomalies.push({
      walletAddress,
      txHash: tx.hash,
      anomalyType: 'failed_tx',
      severity: 'low',
      details: {
        blockNumber: tx.blockNumber,
        txType: tx.txType,
        gasUsed: tx.gasUsed,
      },
      detectedAt: now,
    });
  }

  const txValue = BigInt(tx.valueWei);

  // 2. Large transfer — >50% of balance in a single tx
  if (txValue > 0n && ethBalance > 0n) {
    const transferPct = Number((txValue * 100n) / ethBalance);
    if (transferPct >= config.largeTransferThresholdPct) {
      anomalies.push({
        walletAddress,
        txHash: tx.hash,
        anomalyType: 'large_transfer',
        severity: severityFromPct(transferPct),
        details: {
          transferEth: weiToEth(txValue),
          balanceEth: weiToEth(ethBalance),
          pctOfBalance: transferPct,
          blockNumber: tx.blockNumber,
        },
        detectedAt: now,
      });
    }
  }

  // 3. Unusual spend velocity — total ETH out in window > threshold
  const windowStart = tx.blockNumber - config.velocityWindowBlocks;
  const outflowInWindow = recentTxs
    .filter(
      (t) =>
        t.blockNumber >= windowStart &&
        t.fromAddress.toLowerCase() === walletAddress.toLowerCase() &&
        t.status === 1
    )
    .reduce((sum, t) => sum + BigInt(t.valueWei), 0n);

  const totalOutflowEth = weiToEth(outflowInWindow + txValue);
  if (totalOutflowEth >= config.velocityThresholdEth) {
    anomalies.push({
      walletAddress,
      txHash: tx.hash,
      anomalyType: 'high_velocity',
      severity: severityFromVelocity(totalOutflowEth, config.velocityThresholdEth),
      details: {
        totalOutflowEth,
        windowBlocks: config.velocityWindowBlocks,
        thresholdEth: config.velocityThresholdEth,
        txCount: recentTxs.filter((t) => t.blockNumber >= windowStart).length + 1,
        blockNumber: tx.blockNumber,
      },
      detectedAt: now,
    });
  }

  return anomalies;
}
