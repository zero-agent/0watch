import { beforeEach, describe, expect, it } from '@jest/globals';
import { createApp } from '../../src/api/app.js';
import { IndexerDB } from '../../src/indexer/db.js';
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

describe('health endpoints', () => {
  it('returns shared indexer status on /api/health', async () => {
    const db = makeDb();
    db.setIndexerStatus('running', null);
    db.setLastIndexedBlock(17000000);
    db.addWallet(WALLET_A, 'tracked');

    const res = await req(createApp(db), 'GET', '/api/health');
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      status: string;
      indexer: { status: string; lastSyncedBlock: number; watchedWalletCount: number };
    };
    expect(json.status).toBe('ok');
    expect(json.indexer.status).toBe('running');
    expect(json.indexer.lastSyncedBlock).toBe(17000000);
    expect(json.indexer.watchedWalletCount).toBe(1);
  });

  it('returns degraded when the indexer is in error state', async () => {
    const db = makeDb();
    db.setIndexerStatus('error', 'rpc timeout');

    const res = await req(createApp(db), 'GET', '/health');
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      status: string;
      indexer: { status: string; lastError: string | null };
    };
    expect(json.status).toBe('degraded');
    expect(json.indexer.status).toBe('error');
    expect(json.indexer.lastError).toBe('rpc timeout');
  });
});

describe('wallet endpoints', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    app = createApp(db);
  });

  it('adds wallets and returns wallet summaries with balance + webhook metadata', async () => {
    const addRes = await req(app, 'POST', '/api/wallets', {
      address: WALLET_A,
      label: 'treasury',
    });
    expect(addRes.status).toBe(201);

    const addJson = (await addRes.json()) as { added: string; label: string };
    expect(addJson.added).toBe(WALLET_A.toLowerCase());
    expect(addJson.label).toBe('treasury');

    db.upsertBalance({
      walletAddress: WALLET_A,
      asset: 'ETH',
      balance: '2500000000000000000',
      updatedAt: 1700000000000,
    });
    db.addWebhook('https://alerts.example.com/hook', WALLET_A, 1.5);

    const listRes = await req(app, 'GET', '/api/wallets');
    expect(listRes.status).toBe(200);

    const listJson = (await listRes.json()) as {
      wallets: Array<{
        address: string;
        label: string;
        ethBalanceWei: string | null;
        balanceUpdatedAt: number | null;
        activeWebhookCount: number;
      }>;
    };
    expect(listJson.wallets).toEqual([
      expect.objectContaining({
        address: WALLET_A.toLowerCase(),
        label: 'treasury',
        ethBalanceWei: '2500000000000000000',
        balanceUpdatedAt: 1700000000000,
        activeWebhookCount: 1,
      }),
    ]);
  });

  it('returns stored transactions for a watched wallet', async () => {
    db.addWallet(WALLET_A, 'tracked');
    db.insertTransaction({
      hash: '0xdeadbeef',
      blockNumber: 17000000,
      timestamp: 1700000000,
      fromAddress: WALLET_A,
      toAddress: WALLET_B,
      valueWei: '500000000000000000',
      txType: 'eth_transfer',
      decodedData: null,
      gasUsed: 21000,
      status: 1,
      chainId: 8453,
    });

    const res = await req(app, 'GET', `/api/wallets/${WALLET_A}/transactions`);
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      count: number;
      transactions: Array<{ hash: string; txType: string }>;
    };
    expect(json.count).toBe(1);
    expect(json.transactions[0]).toEqual(
      expect.objectContaining({
        hash: '0xdeadbeef',
        txType: 'eth_transfer',
      })
    );
  });

  it('returns anomalies through /api/anomalies with wallet filtering', async () => {
    db.addWallet(WALLET_A, 'tracked');
    db.insertAnomaly({
      walletAddress: WALLET_A,
      txHash: '0xabc123',
      anomalyType: 'failed_tx',
      severity: 'low',
      details: { reason: 'out of gas' },
      detectedAt: Date.now(),
    });

    const res = await req(app, 'GET', `/api/anomalies?wallet=${WALLET_A}`);
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      count: number;
      anomalies: Array<{ txHash: string; anomalyType: string }>;
    };
    expect(json.count).toBe(1);
    expect(json.anomalies[0]).toEqual(
      expect.objectContaining({
        txHash: '0xabc123',
        anomalyType: 'failed_tx',
      })
    );
  });
});

describe('webhook endpoints', () => {
  let db: IndexerDB;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = makeDb();
    db.addWallet(WALLET_A, 'tracked');
    app = createApp(db);
  });

  it('creates, lists, and deletes a webhook', async () => {
    const createRes = await req(app, 'POST', '/api/webhooks', {
      url: 'https://hooks.example.com/high-value',
      wallet_address: WALLET_A,
      threshold_eth: 2.5,
    });
    expect(createRes.status).toBe(201);

    const created = (await createRes.json()) as {
      id: number;
      url: string;
      walletAddress: string;
      thresholdEth: number;
    };
    expect(created.url).toBe('https://hooks.example.com/high-value');
    expect(created.walletAddress).toBe(WALLET_A.toLowerCase());
    expect(created.thresholdEth).toBe(2.5);

    const listRes = await req(app, 'GET', `/api/webhooks?wallet=${WALLET_A}`);
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { count: number; webhooks: unknown[] };
    expect(listJson.count).toBe(1);

    const deleteRes = await req(app, 'DELETE', `/api/webhooks/${created.id}`);
    expect(deleteRes.status).toBe(200);
    const deleteJson = (await deleteRes.json()) as { deleted: number };
    expect(deleteJson.deleted).toBe(created.id);
  });

  it('returns deliveries with wallet filtering and limit validation', async () => {
    const webhook = db.addWebhook('https://hooks.example.com/high-value', WALLET_A, 1);
    db.insertWebhookDelivery({
      webhookId: webhook.id,
      webhookUrl: webhook.url,
      walletAddress: WALLET_A,
      txHash: '0xfeed',
      event: 'high_value_transaction',
      status: 'delivered',
      error: null,
      deliveredAt: Date.now(),
    });

    const res = await req(app, 'GET', `/api/deliveries?wallet=${WALLET_A}&limit=10`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      count: number;
      deliveries: Array<{ txHash: string; status: string }>;
    };
    expect(json.count).toBe(1);
    expect(json.deliveries[0]).toEqual(
      expect.objectContaining({
        txHash: '0xfeed',
        status: 'delivered',
      })
    );

    const badLimitRes = await req(app, 'GET', '/api/deliveries?limit=0');
    expect(badLimitRes.status).toBe(400);
  });

  it('rejects invalid webhook payloads and unknown wallets', async () => {
    const invalidSchemeRes = await req(app, 'POST', '/api/webhooks', {
      url: 'ftp://hooks.example.com/high-value',
      wallet_address: WALLET_A,
      threshold_eth: 1,
    });
    expect(invalidSchemeRes.status).toBe(400);

    const missingWalletRes = await req(app, 'POST', '/api/webhooks', {
      url: 'https://hooks.example.com/high-value',
      wallet_address: WALLET_B,
      threshold_eth: 1,
    });
    expect(missingWalletRes.status).toBe(404);
  });
});
