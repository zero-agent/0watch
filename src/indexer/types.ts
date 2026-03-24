export type Address = `0x${string}`;

export type TxType =
  | 'eth_transfer'
  | 'erc20_transfer'
  | 'erc20_approval'
  | 'uniswap_swap'
  | 'unknown';

export type AnomalyType = 'high_velocity' | 'large_transfer' | 'failed_tx';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export interface WalletRecord {
  address: Address;
  label: string;
  addedAt: number;
}

export interface DecodedTransfer {
  to: Address;
  value: bigint;
  tokenAddress?: Address;
  tokenSymbol?: string;
}

export interface DecodedApproval {
  spender: Address;
  value: bigint;
  tokenAddress: Address;
}

export interface DecodedSwap {
  router: Address;
  inputToken?: Address;
  outputToken?: Address;
  amountIn?: bigint;
  amountOut?: bigint;
}

export interface TransactionRecord {
  hash: string;
  blockNumber: number;
  timestamp: number;
  fromAddress: Address;
  toAddress: Address | null;
  valueWei: string;
  txType: TxType;
  decodedData: DecodedTransfer | DecodedApproval | DecodedSwap | null;
  gasUsed: number;
  status: 0 | 1;
  chainId: number;
}

export interface AnomalyRecord {
  id?: number;
  walletAddress: Address;
  txHash: string;
  anomalyType: AnomalyType;
  severity: Severity;
  details: Record<string, unknown>;
  detectedAt: number;
}

export interface BalanceRecord {
  walletAddress: Address;
  asset: string;
  balance: string;
  updatedAt: number;
}

export interface WebhookRecord {
  id: number;
  url: string;
  walletAddress: Address;
  thresholdEth: number;
  createdAt: number;
}

export interface WebhookDeliveryRecord {
  id: number;
  webhookId: number;
  webhookUrl: string;
  walletAddress: Address;
  txHash: string;
  event: string;
  status: 'delivered' | 'failed';
  error: string | null;
  deliveredAt: number;
}

export interface IndexerConfig {
  chainId: number;
  rpcUrl: string;
  dbPath: string;
  pollIntervalMs: number;
  velocityWindowBlocks: number;
  velocityThresholdEth: number;
  largeTransferThresholdPct: number;
}
