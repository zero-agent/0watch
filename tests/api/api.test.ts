/**
 * API layer tests for the 0watch REST API.
 * Uses an in-memory SQLite DB — no running server, no network.
 */
import { describe, it, expect, beforeEach } from '@jest/globals';
import { IndexerDB } from '../../src/indexer/db.js';
import { createApp } from '../../src/api/app.js';
import type { Address } from '../../src/indexer/types.js';

const WALLET_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as Address;
const WALLET_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as Address;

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

// ── Health ────────────────────────────────────────────────────────────────

describe('GET /api/health', () => {
  it('returns 200 with status ok', async () => {
    const app = createApp(makeDb());
    const res = await req(app, 'GET', '/api/health');
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; timestamp: number };
    expect(json.status).toBe('ok');
    expect(typeof json.timestamp).toBe('number');
  });
});

// ── GET /api/wallets ──────────────────────────────────────────────────────

describe('GET /api/wallets', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    app = createApp(db);
  });

  it('returns empty list initially', async () => {
    const res = await req(app, 'GET', '/api/wallets');
    expect(res.status).toBe(200);
    const json = (await res.json()) as { wallets: unknown[] };
    expect(json.wallets).toEqual([]);
  });

  it('returns added wallets', async () => {
    db.addWallet(WALLET_A, 'my wallet');
    const res = await req(app, 'GET', '/api/wallets');
    const json = (await res.json()) as { wallets: Array<{ address: string; label: string }> };
    expect(json.wallets).toHaveLength(1);
    expect(json.wallets[0].address).toBe(WALLET_A.toLowerCase());
    expect(json.wallets[0].label).toBe('my wallet');
  });

  it('returns multiple wallets', async () => {
    db.addWallet(WALLET_A, 'a');
    db.addWallet(WALLET_B, 'b');
    const res = await req(app, 'GET', '/api/wallets');
    const json = (await res.json()) as { wallets: unknown[] };
    expect(json.wallets).toHaveLength(2);
  });
});

// ── POST /api/wallets ─────────────────────────────────────────────────────

describe('POST /api/wallets', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    app = createApp(db);
  });

  it('adds a wallet with label and returns 201', async () => {
    const res = await req(app, 'POST', '/api/wallets', { address: WALLET_A, label: 'hot wallet' });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { address: string; label: string };
    expect(json.address).toBe(WALLET_A.toLowerCase());
    expect(json.label).toBe('hot wallet');
  });

  it('adds a wallet without label', async () => {
    const res = await req(app, 'POST', '/api/wallets', { address: WALLET_A });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { label: string };
    expect(json.label).toBe('');
  });

  it('persists the wallet in DB', async () => {
    await req(app, 'POST', '/api/wallets', { address: WALLET_A });
    expect(db.isWatched(WALLET_A)).toBe(true);
  });

  it('returns 400 for missing address', async () => {
    const res = await req(app, 'POST', '/api/wallets', { label: 'test' });
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/invalid or missing address/i);
  });

  it('returns 400 for invalid address (not hex)', async () => {
    const res = await req(app, 'POST', '/api/wallets', { address: 'not-an-address' });
    expect(res.status).toBe(400);
  });

  it('returns 400 for address missing 0x prefix', async () => {
    const res = await req(app, 'POST', '/api/wallets', {
      address: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    });
    expect(res.status).toBe(400);
  });

  it('returns 400 for address too short', async () => {
    const res = await req(app, 'POST', '/api/wallets', { address: '0xabc' });
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid JSON body', async () => {
    const res = await app.request('/api/wallets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    });
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/invalid json/i);
  });

  it('is idempotent — adding same wallet twice does not error', async () => {
    await req(app, 'POST', '/api/wallets', { address: WALLET_A });
    const res = await req(app, 'POST', '/api/wallets', { address: WALLET_A });
    expect(res.status).toBe(201);
    expect(db.getWallets()).toHaveLength(1); // deduplicated
  });

  it('normalizes address to lowercase', async () => {
    const mixed = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa' as Address;
    const res = await req(app, 'POST', '/api/wallets', { address: mixed });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { address: string };
    expect(json.address).toBe(mixed.toLowerCase());
  });
});

// ── DELETE /api/wallets/:address ──────────────────────────────────────────

describe('DELETE /api/wallets/:address', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    app = createApp(db);
    db.addWallet(WALLET_A, 'test');
  });

  it('deletes an existing wallet and returns 200', async () => {
    const res = await req(app, 'DELETE', `/api/wallets/${WALLET_A}`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { deleted: string };
    expect(json.deleted).toBe(WALLET_A.toLowerCase());
  });

  it('removes the wallet from DB', async () => {
    await req(app, 'DELETE', `/api/wallets/${WALLET_A}`);
    expect(db.isWatched(WALLET_A)).toBe(false);
  });

  it('returns 404 for non-existent wallet', async () => {
    const res = await req(app, 'DELETE', `/api/wallets/${WALLET_B}`);
    expect(res.status).toBe(404);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/not found/i);
  });

  it('returns 400 for invalid address format', async () => {
    const res = await req(app, 'DELETE', '/api/wallets/0xinvalid');
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/invalid address/i);
  });
});

// ── GET /api/wallets/:address/transactions ────────────────────────────────

describe('GET /api/wallets/:address/transactions', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    app = createApp(db);
    db.addWallet(WALLET_A, 'test');
  });

  it('returns empty list for wallet with no transactions', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { transactions: unknown[]; count: number; address: string };
    expect(json.transactions).toEqual([]);
    expect(json.count).toBe(0);
    expect(json.address).toBe(WALLET_A.toLowerCase());
  });

  it('returns stored transactions', async () => {
    db.insertTransaction({
      hash: '0xdeadbeef',
      blockNumber: 1000,
      timestamp: 1700000000,
      fromAddress: WALLET_A,
      toAddress: WALLET_B,
      valueWei: '1000000000000000000',
      txType: 'eth_transfer',
      decodedData: null,
      gasUsed: 21000,
      status: 1,
      chainId: 8453,
    });
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions`);
    const json = (await res.json()) as { transactions: unknown[]; count: number };
    expect(json.count).toBe(1);
    expect(json.transactions).toHaveLength(1);
  });

  it('returns 404 for unwatched wallet', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_B}/transactions`);
    expect(res.status).toBe(404);
  });

  it('returns 400 for invalid address', async () => {
    const res = await req(app, 'GET', '/api/wallets/0xinvalid/transactions');
    expect(res.status).toBe(400);
  });

  it('respects limit query param', async () => {
    for (let i = 0; i < 5; i++) {
      db.insertTransaction({
        hash: `0x${i.toString().padStart(64, '0')}`,
        blockNumber: 1000 + i,
        timestamp: 1700000000 + i,
        fromAddress: WALLET_A,
        toAddress: WALLET_B,
        valueWei: '1000',
        txType: 'eth_transfer',
        decodedData: null,
        gasUsed: 21000,
        status: 1,
        chainId: 8453,
      });
    }
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions?limit=2`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { transactions: unknown[]; count: number };
    expect(json.transactions).toHaveLength(2);
    expect(json.count).toBe(2);
  });

  it('returns 400 for limit=0', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions?limit=0`);
    expect(res.status).toBe(400);
  });

  it('returns 400 for limit above 1000', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions?limit=1001`);
    expect(res.status).toBe(400);
  });

  it('returns 400 for non-numeric limit', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions?limit=abc`);
    expect(res.status).toBe(400);
  });

  it('includes transactions where wallet is recipient', async () => {
    db.insertTransaction({
      hash: '0xincomingtx',
      blockNumber: 1000,
      timestamp: 1700000000,
      fromAddress: WALLET_B,
      toAddress: WALLET_A,
      valueWei: '500000000000000000',
      txType: 'eth_transfer',
      decodedData: null,
      gasUsed: 21000,
      status: 1,
      chainId: 8453,
    });
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions`);
    const json = (await res.json()) as { count: number };
    expect(json.count).toBe(1);
  });
});

// ── GET /api/wallets/:address/alerts ──────────────────────────────────────

describe('GET /api/wallets/:address/alerts', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    app = createApp(db);
    db.addWallet(WALLET_A, 'test');
  });

  it('returns empty list for wallet with no alerts', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { alerts: unknown[]; count: number; address: string };
    expect(json.alerts).toEqual([]);
    expect(json.count).toBe(0);
    expect(json.address).toBe(WALLET_A.toLowerCase());
  });

  it('returns stored anomalies', async () => {
    db.insertAnomaly({
      walletAddress: WALLET_A,
      txHash: '0xdeadbeef',
      anomalyType: 'failed_tx',
      severity: 'low',
      details: { reason: 'out of gas' },
      detectedAt: Date.now(),
    });
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts`);
    const json = (await res.json()) as {
      alerts: Array<{ anomalyType: string; severity: string }>;
      count: number;
    };
    expect(json.count).toBe(1);
    expect(json.alerts[0].anomalyType).toBe('failed_tx');
    expect(json.alerts[0].severity).toBe('low');
  });

  it('returns 404 for unwatched wallet', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_B}/alerts`);
    expect(res.status).toBe(404);
  });

  it('returns 400 for invalid address', async () => {
    const res = await req(app, 'GET', '/api/wallets/0xinvalid/alerts');
    expect(res.status).toBe(400);
  });

  it('respects limit query param', async () => {
    for (let i = 0; i < 5; i++) {
      db.insertAnomaly({
        walletAddress: WALLET_A,
        txHash: `0x${i.toString().padStart(64, '0')}`,
        anomalyType: 'failed_tx',
        severity: 'low',
        details: {},
        detectedAt: Date.now() + i,
      });
    }
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts?limit=3`);
    const json = (await res.json()) as { alerts: unknown[]; count: number };
    expect(json.alerts).toHaveLength(3);
    expect(json.count).toBe(3);
  });

  it('returns 400 for limit=0', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts?limit=0`);
    expect(res.status).toBe(400);
  });

  it('returns 400 for limit above 500', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts?limit=501`);
    expect(res.status).toBe(400);
  });

  it('returns 400 for non-numeric limit', async () => {
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts?limit=xyz`);
    expect(res.status).toBe(400);
  });

  it('returns all severity levels', async () => {
    const severities = ['low', 'medium', 'high', 'critical'] as const;
    const types = ['failed_tx', 'large_transfer', 'high_velocity', 'large_transfer'] as const;
    for (let i = 0; i < 4; i++) {
      db.insertAnomaly({
        walletAddress: WALLET_A,
        txHash: `0x${i.toString().padStart(64, '0')}`,
        anomalyType: types[i],
        severity: severities[i],
        details: {},
        detectedAt: Date.now() + i,
      });
    }
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts`);
    const json = (await res.json()) as { alerts: Array<{ severity: string }> };
    const sev = new Set(json.alerts.map((a) => a.severity));
    expect(sev).toContain('low');
    expect(sev).toContain('medium');
    expect(sev).toContain('high');
    expect(sev).toContain('critical');
  });
});

// ── Response shape validation ─────────────────────────────────────────────

describe('transaction record shape', () => {
  it('includes all required fields', async () => {
    const db = makeDb();
    const app = createApp(db);
    db.addWallet(WALLET_A, 'test');
    db.insertTransaction({
      hash: '0xdeadbeef01234567890123456789012345678901234567890123456789012345',
      blockNumber: 5000000,
      timestamp: 1700000000,
      fromAddress: WALLET_A,
      toAddress: WALLET_B,
      valueWei: '2000000000000000000',
      txType: 'eth_transfer',
      decodedData: null,
      gasUsed: 21000,
      status: 1,
      chainId: 8453,
    });
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions`);
    const json = (await res.json()) as { transactions: Array<Record<string, unknown>> };
    const tx = json.transactions[0];
    expect(typeof tx.hash).toBe('string');
    expect(typeof tx.blockNumber).toBe('number');
    expect(typeof tx.timestamp).toBe('number');
    expect(typeof tx.fromAddress).toBe('string');
    expect(typeof tx.valueWei).toBe('string');
    expect(typeof tx.txType).toBe('string');
    expect(typeof tx.gasUsed).toBe('number');
    expect(typeof tx.status).toBe('number');
    expect(typeof tx.chainId).toBe('number');
    expect(tx.status).toBe(1);
    expect(tx.chainId).toBe(8453);
    expect(tx.blockNumber).toBe(5000000);
    expect(tx.valueWei).toBe('2000000000000000000');
  });
});

describe('alert record shape', () => {
  it('includes all required fields', async () => {
    const db = makeDb();
    const app = createApp(db);
    db.addWallet(WALLET_A, 'test');
    const now = Date.now();
    db.insertAnomaly({
      walletAddress: WALLET_A,
      txHash: '0xabc123',
      anomalyType: 'large_transfer',
      severity: 'high',
      details: { amount: '1000000000000000000', threshold: '500000000000000000' },
      detectedAt: now,
    });
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts`);
    const json = (await res.json()) as { alerts: Array<Record<string, unknown>> };
    const alert = json.alerts[0];
    expect(typeof alert.walletAddress).toBe('string');
    expect(typeof alert.txHash).toBe('string');
    expect(typeof alert.anomalyType).toBe('string');
    expect(typeof alert.severity).toBe('string');
    expect(typeof alert.detectedAt).toBe('number');
    expect(alert.anomalyType).toBe('large_transfer');
    expect(alert.severity).toBe('high');
    expect(alert.txHash).toBe('0xabc123');
  });
});

// ── Ordering ─────────────────────────────────────────────────────────────

describe('GET /api/wallets/:address/transactions ordering', () => {
  it('returns transactions most-recent first', async () => {
    const db = makeDb();
    const app = createApp(db);
    db.addWallet(WALLET_A, 'test');
    for (let i = 1; i <= 3; i++) {
      db.insertTransaction({
        hash: `0x${i.toString().padStart(64, '0')}`,
        blockNumber: 1000 + i,
        timestamp: 1700000000 + i,
        fromAddress: WALLET_A,
        toAddress: WALLET_B,
        valueWei: '1000',
        txType: 'eth_transfer',
        decodedData: null,
        gasUsed: 21000,
        status: 1,
        chainId: 8453,
      });
    }
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions`);
    const json = (await res.json()) as { transactions: Array<{ blockNumber: number }> };
    const blocks = json.transactions.map((t) => t.blockNumber);
    expect(blocks[0]).toBeGreaterThanOrEqual(blocks[1]);
    expect(blocks[1]).toBeGreaterThanOrEqual(blocks[2]);
  });
});

describe('GET /api/wallets/:address/alerts ordering', () => {
  it('returns alerts most-recent first', async () => {
    const db = makeDb();
    const app = createApp(db);
    db.addWallet(WALLET_A, 'test');
    for (let i = 1; i <= 3; i++) {
      db.insertAnomaly({
        walletAddress: WALLET_A,
        txHash: `0x${i.toString().padStart(64, '0')}`,
        anomalyType: 'failed_tx',
        severity: 'low',
        details: {},
        detectedAt: 1700000000 + i,
      });
    }
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/alerts`);
    const json = (await res.json()) as { alerts: Array<{ detectedAt: number }> };
    const times = json.alerts.map((a) => a.detectedAt);
    expect(times[0]).toBeGreaterThanOrEqual(times[1]);
    expect(times[1]).toBeGreaterThanOrEqual(times[2]);
  });
});

// ── CORS and routing ──────────────────────────────────────────────────────

describe('CORS headers', () => {
  it('returns access-control-allow-origin header', async () => {
    const app = createApp(makeDb());
    const res = await req(app, 'GET', '/api/health');
    expect(res.headers.get('access-control-allow-origin')).toBeTruthy();
  });
});

describe('unknown routes', () => {
  it('returns 404 for GET /api/unknown', async () => {
    const app = createApp(makeDb());
    const res = await req(app, 'GET', '/api/unknown');
    expect(res.status).toBe(404);
  });

  it('returns 404 for GET /api/wallets/:address/unknown', async () => {
    const app = createApp(makeDb());
    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/unknown`);
    expect(res.status).toBe(404);
  });
});
