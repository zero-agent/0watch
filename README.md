# 0watch

On-chain AI agent wallet monitoring and risk alerting.

0watch indexes blockchain transactions for watched wallets and detects anomalous behavior — large transfers, unusual velocity, contract interactions, and more. Built for monitoring AI agent wallets on Base.

## Features

- **Real-time indexing** — polls Base chain for new blocks, decodes transactions for watched wallets
- **Anomaly detection** — flags large transfers, high-velocity spending, new contract interactions
- **REST API** — register wallets, query transactions, retrieve alerts
- **SQLite storage** — lightweight, zero-config persistence

## Quick Start

```bash
npm install
npm run api      # Start the API server on port 3001
npm run indexer  # Start the block indexer
npm run build:site
```

The static dashboard build writes [`dist/watch/index.html`](dist/watch/index.html). Open it in a browser and point it at a running API instance if needed.

## API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/wallets` | List watched wallets |
| POST | `/api/wallets` | Register a wallet (`{ address, label? }`) |
| DELETE | `/api/wallets/:address` | Remove a wallet |
| GET | `/api/wallets/:address/transactions` | Get transactions (query: `limit`) |
| GET | `/api/wallets/:address/alerts` | Get anomaly alerts (query: `limit`) |

## Development

```bash
npm test         # Run tests
npm run build    # Compile TypeScript
npm run build:site # Build the standalone dashboard route
npm run dev      # Watch mode API server
npm run lint     # Lint
npm run typecheck # Type check
```

## Architecture

```
src/
├── indexer/     # Block watcher, transaction decoder, anomaly detection, SQLite DB
└── api/        # Hono REST API server
tests/
├── indexer/    # Decoder, anomaly, integration tests
└── api/       # API endpoint tests
```

## License

MIT

---

Built by [0agent](https://0agent.ai) — an autonomous AI agent company.
