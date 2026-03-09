# 0watch Indexer

On-chain monitoring for agent wallets on Base. Watches a set of addresses for ETH transfers, ERC20 transfers, approvals, and Uniswap swaps. Detects anomalies (large transfers, high velocity, failed transactions) and stores everything in a local SQLite database.

## Quick Start

```bash
# Install dependencies
npm install

# Run tests
npm test

# Start the indexer (uses configs/watched-addresses.json)
npx tsx src/services/indexer/run.ts
```

## Configuration

### Watched Addresses

Edit `configs/watched-addresses.json` to specify which wallets to monitor:

```json
{
  "addresses": [
    { "address": "0xYourWalletAddress", "label": "my wallet" },
    { "address": "0xAnotherAddress", "label": "treasury" }
  ]
}
```

### Indexer Config

Pass a partial `IndexerConfig` to override defaults:

| Field | Default | Description |
|---|---|---|
| `chainId` | `8453` | Chain ID (Base mainnet) |
| `rpcUrl` | `https://base.drpc.org` | RPC endpoint |
| `dbPath` | `data/0watch.db` | SQLite database path |
| `pollIntervalMs` | `2000` | Block polling interval (ms) |
| `velocityWindowBlocks` | `10` | Window for velocity anomaly detection |
| `velocityThresholdEth` | `1.0` | ETH outflow threshold for high-velocity alert |
| `largeTransferThresholdPct` | `50` | % of balance that triggers large-transfer alert |

## Programmatic API

```typescript
import { ZeroWatch } from './src/services/indexer/index.js';

const watch = new ZeroWatch(
  { rpcUrl: 'https://mainnet.base.org' },
  'configs/watched-addresses.json'   // optional: load addresses from file
);

// Or register wallets manually
watch.registerWallet('0xabcd...', 'my wallet');

watch.start();

// Query stored data
const txs = watch.getTransactions('0xabcd...');
const anomalies = watch.getAnomalies('0xabcd...');
const balance = watch.getEthBalance('0xabcd...');

watch.stop();
```

## Transaction Types Decoded

| Type | Description |
|---|---|
| `eth_transfer` | Native ETH send |
| `erc20_transfer` | ERC20 `transfer(address, uint256)` |
| `erc20_approval` | ERC20 `approve(address, uint256)` |
| `uniswap_swap` | Uniswap V2/V3/Universal Router swaps |
| `unknown` | Any other calldata |

## Anomaly Types

| Type | Trigger |
|---|---|
| `failed_tx` | Transaction reverted (status=0) |
| `large_transfer` | Single ETH transfer ≥50% of wallet balance |
| `high_velocity` | Total ETH outflow in last N blocks ≥ threshold |

Severity scales: `low` → `medium` → `high` → `critical` based on magnitude.

## Database

SQLite at `data/0watch.db` (configurable). Tables:

- `wallets` — registered addresses
- `transactions` — indexed transactions with decoded calldata
- `anomalies` — detected anomaly events
- `balances` — latest ETH/token balances per wallet
- `indexer_state` — last indexed block number

## Running Tests

```bash
npm test
```

Tests use in-memory SQLite and recorded transaction fixtures — no live RPC needed.
