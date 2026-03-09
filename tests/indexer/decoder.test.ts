import { describe, it, expect } from '@jest/globals';
import { decodeTransaction, SELECTORS } from '../../src/indexer/decoder.js';
import type { RawTx } from '../../src/indexer/decoder.js';
import type { Address } from '../../src/indexer/types.js';

const ADDR_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as Address;
const ADDR_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as Address;
const TOKEN = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' as Address; // USDC on Base

function padAddr(addr: string): string {
  return addr.slice(2).toLowerCase().padStart(64, '0');
}

function padUint256(n: bigint): string {
  return n.toString(16).padStart(64, '0');
}

describe('decodeTransaction', () => {
  it('decodes pure ETH transfer', () => {
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: ADDR_B,
      value: 1000000000000000000n, // 1 ETH
      input: '0x',
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('eth_transfer');
    expect(result.decodedData).not.toBeNull();
    const decoded = result.decodedData as { to: Address; value: bigint };
    expect(decoded.to).toBe(ADDR_B);
    expect(decoded.value).toBe(1000000000000000000n);
  });

  it('returns unknown for zero-value call with no data', () => {
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: ADDR_B,
      value: 0n,
      input: '0x',
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('unknown');
    expect(result.decodedData).toBeNull();
  });

  it('returns unknown for contract creation (no to)', () => {
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: null,
      value: 0n,
      input: '0x6060604052',
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('unknown');
  });

  it('decodes ERC20 transfer', () => {
    const calldata = SELECTORS.ERC20_TRANSFER + padAddr(ADDR_B) + padUint256(500000n);
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: TOKEN,
      value: 0n,
      input: calldata,
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('erc20_transfer');
    const decoded = result.decodedData as { to: Address; value: bigint; tokenAddress: Address };
    expect(decoded.to.toLowerCase()).toBe(ADDR_B.toLowerCase());
    expect(decoded.value).toBe(500000n);
    expect(decoded.tokenAddress).toBe(TOKEN);
  });

  it('decodes ERC20 approval', () => {
    const MAX = 2n ** 256n - 1n;
    const calldata = SELECTORS.ERC20_APPROVAL + padAddr(ADDR_B) + padUint256(MAX);
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: TOKEN,
      value: 0n,
      input: calldata,
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('erc20_approval');
    const decoded = result.decodedData as {
      spender: Address;
      value: bigint;
      tokenAddress: Address;
    };
    expect(decoded.spender.toLowerCase()).toBe(ADDR_B.toLowerCase());
    expect(decoded.value).toBe(MAX);
    expect(decoded.tokenAddress).toBe(TOKEN);
  });

  it('decodes Uniswap V3 exactInputSingle as uniswap_swap', () => {
    const arbitraryCalldata = '00'.repeat(200);
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: '0x2626664c2603336e57b271c5c0b26f421741e481' as Address, // Uniswap V3 Base router
      value: 0n,
      input: SELECTORS.UNISWAP_V3_EXACT_INPUT_SINGLE + arbitraryCalldata,
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('uniswap_swap');
    const decoded = result.decodedData as { router: Address };
    expect(decoded.router.toLowerCase()).toBe(tx.to!.toLowerCase());
  });

  it('returns unknown for unrecognized calldata', () => {
    const tx: RawTx = {
      hash: '0xabc',
      from: ADDR_A,
      to: ADDR_B,
      value: 0n,
      input: '0xdeadbeef00000000',
    };
    const result = decodeTransaction(tx);
    expect(result.txType).toBe('unknown');
  });
});
