import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { IndexerDB } from '../indexer/db.js';
import type { Address } from '../indexer/types.js';

// Validate ethereum address format
function isAddress(addr: string): addr is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

export function createApp(db: IndexerDB): Hono {
  const app = new Hono();

  app.use('*', cors());

  // GET /api/health
  app.get('/api/health', (c) => {
    return c.json({ status: 'ok', timestamp: Date.now() });
  });

  // GET /api/wallets
  app.get('/api/wallets', (c) => {
    const wallets = db.getWallets();
    return c.json({ wallets });
  });

  // POST /api/wallets
  app.post('/api/wallets', async (c) => {
    let body: { address?: string; label?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const { address, label } = body;
    if (!address || !isAddress(address)) {
      return c.json({ error: 'Invalid or missing address (must be 0x-prefixed 40-char hex)' }, 400);
    }

    db.addWallet(address, label ?? '');
    return c.json({ address: address.toLowerCase(), label: label ?? '' }, 201);
  });

  // DELETE /api/wallets/:address
  app.delete('/api/wallets/:address', (c) => {
    const { address } = c.req.param();
    if (!isAddress(address)) {
      return c.json({ error: 'Invalid address format' }, 400);
    }

    if (!db.isWatched(address)) {
      return c.json({ error: 'Wallet not found' }, 404);
    }

    db.removeWallet(address);
    return c.json({ deleted: address.toLowerCase() });
  });

  // GET /api/wallets/:address/transactions
  app.get('/api/wallets/:address/transactions', (c) => {
    const { address } = c.req.param();
    if (!isAddress(address)) {
      return c.json({ error: 'Invalid address format' }, 400);
    }

    const limitParam = c.req.query('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 100;
    if (isNaN(limit) || limit < 1 || limit > 1000) {
      return c.json({ error: 'limit must be an integer between 1 and 1000' }, 400);
    }

    if (!db.isWatched(address)) {
      return c.json({ error: 'Wallet not found' }, 404);
    }

    const transactions = db.getTransactionsForWallet(address, limit);
    return c.json({ address: address.toLowerCase(), transactions, count: transactions.length });
  });

  // GET /api/wallets/:address/alerts
  app.get('/api/wallets/:address/alerts', (c) => {
    const { address } = c.req.param();
    if (!isAddress(address)) {
      return c.json({ error: 'Invalid address format' }, 400);
    }

    const limitParam = c.req.query('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 50;
    if (isNaN(limit) || limit < 1 || limit > 500) {
      return c.json({ error: 'limit must be an integer between 1 and 500' }, 400);
    }

    if (!db.isWatched(address)) {
      return c.json({ error: 'Wallet not found' }, 404);
    }

    const alerts = db.getAnomalies(address, limit);
    return c.json({ address: address.toLowerCase(), alerts, count: alerts.length });
  });

  return app;
}
