import { describe, expect, it, jest } from '@jest/globals';
import { IndexerDB } from '../../src/indexer/db.js';
import { WebhookNotifier } from '../../src/indexer/notifier.js';
import type { Address, TransactionRecord } from '../../src/indexer/types.js';

const WALLET_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as Address;
const WALLET_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as Address;

function makeDb(): IndexerDB {
  return new IndexerDB(':memory:');
}

function makeTx(overrides: Partial<TransactionRecord> = {}): TransactionRecord {
  return {
    hash: '0xabc123',
    blockNumber: 17000000,
    timestamp: 1700000000,
    fromAddress: WALLET_A,
    toAddress: WALLET_B,
    valueWei: '2000000000000000000',
    txType: 'eth_transfer',
    decodedData: null,
    gasUsed: 21000,
    status: 1,
    chainId: 8453,
    ...overrides,
  };
}

describe('WebhookNotifier', () => {
  it('delivers JSON payloads to matching http webhooks', async () => {
    const db = makeDb();
    db.addWebhook('https://hooks.example.com/high-value', WALLET_A, 1.5);

    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const notifier = new WebhookNotifier(db, { fetchFn });

    await notifier.notifyTransaction(makeTx());

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://hooks.example.com/high-value');
    expect(init.method).toBe('POST');

    const body = JSON.parse(String(init.body)) as {
      event: string;
      walletAddress: string;
      thresholdEth: number;
      valueEth: number;
      transaction: { hash: string };
    };
    expect(body.event).toBe('high_value_transaction');
    expect(body.walletAddress).toBe(WALLET_A);
    expect(body.thresholdEth).toBe(1.5);
    expect(body.valueEth).toBe(2);
    expect(body.transaction.hash).toBe('0xabc123');
  });

  it('does not deliver when transaction value is below the threshold', async () => {
    const db = makeDb();
    db.addWebhook('https://hooks.example.com/high-value', WALLET_A, 3);

    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const notifier = new WebhookNotifier(db, { fetchFn });

    await notifier.notifyTransaction(makeTx());

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('retries once after a failed delivery', async () => {
    const db = makeDb();
    db.addWebhook('https://hooks.example.com/high-value', WALLET_A, 1);

    const fetchFn = jest
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const sleep = jest.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
    const notifier = new WebhookNotifier(db, { fetchFn, sleep });

    await notifier.notifyTransaction(makeTx());

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(5000);
  });

  it('sends telegram notifications through the bot API', async () => {
    const db = makeDb();
    db.addWebhook('telegram://123456?token=bot-token', WALLET_A, 1);

    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    const notifier = new WebhookNotifier(db, { fetchFn });

    await notifier.notifyTransaction(makeTx());

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.telegram.org/botbot-token/sendMessage');

    const body = JSON.parse(String(init.body)) as { chat_id: string; text: string };
    expect(body.chat_id).toBe('123456');
    expect(body.text).toContain('0watch high-value transaction');
    expect(body.text).toContain(`Wallet: ${WALLET_A}`);
  });
});
