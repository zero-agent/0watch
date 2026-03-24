import { formatEther } from 'viem';
import type { Address, TransactionRecord, WebhookRecord } from './types.js';
import { IndexerDB } from './db.js';
import { createLogger } from '../shared/logger.js';

const logger = createLogger('0watch-notifier');

export interface AlertPayload {
  event: 'high_value_transaction';
  walletAddress: Address;
  thresholdEth: number;
  valueEth: number;
  transaction: {
    hash: string;
    blockNumber: number;
    timestamp: number;
    fromAddress: Address;
    toAddress: Address | null;
    valueWei: string;
    txType: TransactionRecord['txType'];
    status: TransactionRecord['status'];
    chainId: number;
  };
}

interface NotifierDeps {
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class WebhookNotifier {
  private readonly db: IndexerDB;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(db: IndexerDB, deps: NotifierDeps = {}) {
    this.db = db;
    this.fetchFn = deps.fetchFn ?? fetch;
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async notifyTransaction(tx: TransactionRecord): Promise<void> {
    const valueEth = Number(formatEther(BigInt(tx.valueWei)));
    if (!Number.isFinite(valueEth) || valueEth <= 0) return;

    const walletAddresses = [tx.fromAddress, tx.toAddress].filter((address): address is Address =>
      Boolean(address)
    );
    const webhooks = this.db.getMatchingWebhooks(walletAddresses, valueEth);
    if (webhooks.length === 0) return;

    for (const webhook of webhooks) {
      const payload: AlertPayload = {
        event: 'high_value_transaction',
        walletAddress: webhook.walletAddress,
        thresholdEth: webhook.thresholdEth,
        valueEth,
        transaction: {
          hash: tx.hash,
          blockNumber: tx.blockNumber,
          timestamp: tx.timestamp,
          fromAddress: tx.fromAddress,
          toAddress: tx.toAddress,
          valueWei: tx.valueWei,
          txType: tx.txType,
          status: tx.status,
          chainId: tx.chainId,
        },
      };

      await this.deliverWithRetry(webhook, payload);
    }
  }

  private async deliverWithRetry(webhook: WebhookRecord, payload: AlertPayload): Promise<void> {
    try {
      await this.deliver(webhook, payload);
      this.recordDelivery(webhook, payload, 'delivered');
    } catch {
      await this.sleep(5000);
      try {
        await this.deliver(webhook, payload);
        this.recordDelivery(webhook, payload, 'delivered');
      } catch (retryError) {
        this.recordDelivery(
          webhook,
          payload,
          'failed',
          retryError instanceof Error ? retryError.message : String(retryError)
        );
        logger.error('webhook delivery failed after retry', {
          webhookId: webhook.id,
          url: webhook.url,
          error: retryError,
        });
      }
    }
  }

  private async deliver(webhook: WebhookRecord, payload: AlertPayload): Promise<void> {
    if (webhook.url.startsWith('telegram://')) {
      await this.sendTelegram(webhook.url, payload);
      return;
    }

    const response = await this.fetchFn(webhook.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
  }

  private async sendTelegram(url: string, payload: AlertPayload): Promise<void> {
    const parsed = new URL(url);
    const token = parsed.searchParams.get('token');
    const chatId = parsed.searchParams.get('chat_id') ?? parsed.hostname;

    if (!token || !chatId) {
      throw new Error(
        'Invalid telegram webhook URL. Use telegram://<chat_id>?token=<bot_token> or telegram://send?chat_id=<chat_id>&token=<bot_token>'
      );
    }

    const response = await this.fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: this.formatTelegramMessage(payload),
      }),
    });

    if (!response.ok) {
      throw new Error(`Telegram HTTP ${response.status}`);
    }
  }

  private formatTelegramMessage(payload: AlertPayload): string {
    return [
      '0watch high-value transaction',
      `Wallet: ${payload.walletAddress}`,
      `Value: ${payload.valueEth} ETH`,
      `Threshold: ${payload.thresholdEth} ETH`,
      `Hash: ${payload.transaction.hash}`,
      `From: ${payload.transaction.fromAddress}`,
      `To: ${payload.transaction.toAddress ?? 'null'}`,
      `Type: ${payload.transaction.txType}`,
      `Chain: ${payload.transaction.chainId}`,
    ].join('\n');
  }

  private recordDelivery(
    webhook: WebhookRecord,
    payload: AlertPayload,
    status: 'delivered' | 'failed',
    error?: string
  ): void {
    this.db.insertWebhookDelivery({
      webhookId: webhook.id,
      webhookUrl: webhook.url,
      walletAddress: webhook.walletAddress,
      txHash: payload.transaction.hash,
      event: payload.event,
      status,
      error: error ?? null,
      deliveredAt: Date.now(),
    });
  }
}
