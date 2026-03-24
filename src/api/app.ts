import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { IndexerDB } from '../indexer/db.js';
import type { Address } from '../indexer/types.js';
import { createLogger } from '../shared/logger.js';

const logger = createLogger('0watch-api');

function isAddress(addr: string): addr is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

function isWebhookUrl(url: string): boolean {
  return /^https?:\/\//.test(url) || url.startsWith('telegram://');
}

export function createApp(db: IndexerDB): Hono {
  const app = new Hono();

  app.use('*', cors());
  app.use('*', async (c, next) => {
    const startedAt = Date.now();
    await next();
    logger.info('request handled', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - startedAt,
    });
  });

  app.get('/health', (c) => {
    const health = db.getIndexerHealth();
    return c.json({
      status: health.status === 'error' ? 'degraded' : 'ok',
      timestamp: Date.now(),
      indexer: health,
    });
  });

  app.get('/api/health', (c) => {
    const health = db.getIndexerHealth();
    return c.json({
      status: health.status === 'error' ? 'degraded' : 'ok',
      timestamp: Date.now(),
      indexer: health,
    });
  });

  app.get('/api/wallets', (c) => {
    const wallets = db.getWallets().map((wallet) => {
      const ethBalance = db.getBalance(wallet.address, 'ETH');
      const webhooks = db.getWebhooks(wallet.address);
      return {
        ...wallet,
        ethBalanceWei: ethBalance?.balance ?? null,
        balanceUpdatedAt: ethBalance?.updatedAt ?? null,
        activeWebhookCount: webhooks.length,
      };
    });
    return c.json({ wallets });
  });

  app.get('/api/webhooks', (c) => {
    const walletAddress = c.req.query('wallet');
    if (walletAddress) {
      if (!isAddress(walletAddress)) {
        return c.json({ error: 'Invalid address format' }, 400);
      }
      if (!db.isWatched(walletAddress)) {
        return c.json({ error: 'Wallet not found' }, 404);
      }
    }

    const webhooks = db.getWebhooks(walletAddress as Address | undefined);
    return c.json({ webhooks, count: webhooks.length });
  });

  app.get('/api/deliveries', (c) => {
    const walletAddress = c.req.query('wallet');
    if (walletAddress) {
      if (!isAddress(walletAddress)) {
        return c.json({ error: 'Invalid address format' }, 400);
      }
      if (!db.isWatched(walletAddress)) {
        return c.json({ error: 'Wallet not found' }, 404);
      }
    }

    const limitParam = c.req.query('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 25;
    if (Number.isNaN(limit) || limit < 1 || limit > 200) {
      return c.json({ error: 'limit must be an integer between 1 and 200' }, 400);
    }

    const deliveries = db.getWebhookDeliveries(walletAddress as Address | undefined, limit);
    return c.json({ deliveries, count: deliveries.length });
  });

  app.post('/api/webhooks', async (c) => {
    let body: { url?: string; wallet_address?: string; threshold_eth?: number };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const { url, wallet_address: walletAddress, threshold_eth: thresholdEth } = body;
    if (!url || !isWebhookUrl(url)) {
      return c.json({ error: 'Invalid or missing url (must be http(s):// or telegram://)' }, 400);
    }

    if (!walletAddress || !isAddress(walletAddress)) {
      return c.json({ error: 'Invalid or missing wallet_address' }, 400);
    }

    if (!db.isWatched(walletAddress)) {
      return c.json({ error: 'Wallet not found' }, 404);
    }

    if (typeof thresholdEth !== 'number' || !Number.isFinite(thresholdEth) || thresholdEth <= 0) {
      return c.json({ error: 'Invalid or missing threshold_eth (must be a positive number)' }, 400);
    }

    const webhook = db.addWebhook(url, walletAddress, thresholdEth);
    return c.json(webhook, 201);
  });

  app.post('/api/wallets', async (c) => {
    let body: { address?: string; label?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const { address, label } = body;
    if (!address || !isAddress(address)) {
      return c.json({ error: 'Invalid or missing address' }, 400);
    }

    db.addWallet(address, label ?? '');
    return c.json({ added: address.toLowerCase(), label: label ?? '' }, 201);
  });

  app.delete('/api/wallets/:address', (c) => {
    const address = c.req.param('address');
    if (!isAddress(address)) {
      return c.json({ error: 'Invalid address format' }, 400);
    }

    if (!db.isWatched(address)) {
      return c.json({ error: 'Wallet not found' }, 404);
    }

    db.removeWallet(address);
    return c.json({ deleted: address.toLowerCase() });
  });

  app.delete('/api/webhooks/:id', (c) => {
    const id = parseInt(c.req.param('id'), 10);
    if (Number.isNaN(id) || id < 1) {
      return c.json({ error: 'Invalid webhook id' }, 400);
    }

    if (!db.deleteWebhook(id)) {
      return c.json({ error: 'Webhook not found' }, 404);
    }

    return c.json({ deleted: id });
  });

  app.get('/api/wallets/:address/transactions', (c) => {
    const address = c.req.param('address');
    if (!isAddress(address)) {
      return c.json({ error: 'Invalid address format' }, 400);
    }

    if (!db.isWatched(address)) {
      return c.json({ error: 'Wallet not found' }, 404);
    }

    const limitParam = c.req.query('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 100;
    if (Number.isNaN(limit) || limit < 1 || limit > 500) {
      return c.json({ error: 'limit must be an integer between 1 and 500' }, 400);
    }

    const transactions = db.getTransactionsForWallet(address, limit);
    return c.json({ transactions, count: transactions.length });
  });

  app.get('/api/anomalies', (c) => {
    const walletAddress = c.req.query('wallet');
    if (walletAddress) {
      if (!isAddress(walletAddress)) {
        return c.json({ error: 'Invalid address format' }, 400);
      }
      if (!db.isWatched(walletAddress)) {
        return c.json({ error: 'Wallet not found' }, 404);
      }
    }

    const limitParam = c.req.query('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 50;
    if (Number.isNaN(limit) || limit < 1 || limit > 500) {
      return c.json({ error: 'limit must be an integer between 1 and 500' }, 400);
    }

    const anomalies = db.getAnomalies(walletAddress as Address | undefined, limit);
    return c.json({ anomalies, count: anomalies.length });
  });

  return app;
}
