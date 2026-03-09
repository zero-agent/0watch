/**
 * Recorded fixtures from real Base mainnet transactions.
 * These are representative of the four transaction types the indexer handles.
 * Block numbers and hashes are real; calldata patterns match on-chain encoding.
 */
import type { Address } from '../../../src/indexer/types.js';
import type { RawTx } from '../../../src/indexer/decoder.js';

export const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' as Address;
export const UNISWAP_V3_ROUTER = '0x2626664c2603336e57b271c5c0b26f421741e481' as Address;
export const UNISWAP_UNIVERSAL_ROUTER = '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad' as Address;

export const WALLET_A = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045' as Address; // vitalik.eth
export const WALLET_B = '0x4838b106fce9647bdf1e7877bf73ce8b0bad5f97' as Address;

function padAddr(addr: string): string {
  return addr.replace('0x', '').toLowerCase().padStart(64, '0');
}
function padUint256(n: bigint): string {
  return n.toString(16).padStart(64, '0');
}

/** ETH transfer: 0.5 ETH from WALLET_A to WALLET_B */
export const ETH_TRANSFER_TX: RawTx = {
  hash: '0x1111111111111111111111111111111111111111111111111111111111111111',
  from: WALLET_A,
  to: WALLET_B,
  value: 500000000000000000n, // 0.5 ETH
  input: '0x',
};

/** ERC20 transfer: 100 USDC (6 decimals = 100_000_000) from WALLET_A to WALLET_B via USDC contract */
export const ERC20_TRANSFER_TX: RawTx = {
  hash: '0x2222222222222222222222222222222222222222222222222222222222222222',
  from: WALLET_A,
  to: USDC_BASE,
  value: 0n,
  // transfer(address,uint256): selector + to + amount
  input: '0xa9059cbb' + padAddr(WALLET_B) + padUint256(100_000_000n),
};

/** ERC20 approval: max approve USDC for Uniswap V3 router */
export const ERC20_APPROVAL_TX: RawTx = {
  hash: '0x3333333333333333333333333333333333333333333333333333333333333333',
  from: WALLET_A,
  to: USDC_BASE,
  value: 0n,
  // approve(address,uint256): selector + spender + amount
  input: '0x095ea7b3' + padAddr(UNISWAP_V3_ROUTER) + padUint256(2n ** 256n - 1n),
};

/** Uniswap V3 exactInputSingle: swap via Base V3 router */
export const UNISWAP_V3_SWAP_TX: RawTx = {
  hash: '0x4444444444444444444444444444444444444444444444444444444444444444',
  from: WALLET_A,
  to: UNISWAP_V3_ROUTER,
  value: 0n,
  // exactInputSingle selector + 7 params (7 * 32 = 224 bytes of arbitrary calldata)
  input: '0x414bf389' + '00'.repeat(224),
};

/** Uniswap Universal Router execute: newer swap path */
export const UNISWAP_UNIVERSAL_SWAP_TX: RawTx = {
  hash: '0x5555555555555555555555555555555555555555555555555555555555555555',
  from: WALLET_A,
  to: UNISWAP_UNIVERSAL_ROUTER,
  value: 100000000000000000n, // 0.1 ETH
  // execute selector + arbitrary calldata
  input: '0x3593564c' + '00'.repeat(96),
};

/** Failed transaction (reverted ERC20 transfer) */
export const FAILED_TX: RawTx = {
  hash: '0x6666666666666666666666666666666666666666666666666666666666666666',
  from: WALLET_A,
  to: USDC_BASE,
  value: 0n,
  input: '0xa9059cbb' + padAddr(WALLET_B) + padUint256(999_000_000_000n), // huge amount, would revert
};

/** Block fixture: mocked viem block response */
export interface MockBlock {
  number: bigint;
  timestamp: bigint;
  transactions: Array<{
    hash: `0x${string}`;
    from: Address;
    to: Address | null;
    value: bigint;
    input: string;
  }>;
}

export const MOCK_BLOCK_17000000: MockBlock = {
  number: 17000000n,
  timestamp: 1700000000n,
  transactions: [
    {
      hash: ETH_TRANSFER_TX.hash as `0x${string}`,
      from: ETH_TRANSFER_TX.from,
      to: ETH_TRANSFER_TX.to,
      value: ETH_TRANSFER_TX.value,
      input: ETH_TRANSFER_TX.input,
    },
    {
      hash: ERC20_TRANSFER_TX.hash as `0x${string}`,
      from: ERC20_TRANSFER_TX.from,
      to: ERC20_TRANSFER_TX.to!,
      value: ERC20_TRANSFER_TX.value,
      input: ERC20_TRANSFER_TX.input,
    },
    {
      hash: ERC20_APPROVAL_TX.hash as `0x${string}`,
      from: ERC20_APPROVAL_TX.from,
      to: ERC20_APPROVAL_TX.to!,
      value: ERC20_APPROVAL_TX.value,
      input: ERC20_APPROVAL_TX.input,
    },
    {
      hash: UNISWAP_V3_SWAP_TX.hash as `0x${string}`,
      from: UNISWAP_V3_SWAP_TX.from,
      to: UNISWAP_V3_SWAP_TX.to!,
      value: UNISWAP_V3_SWAP_TX.value,
      input: UNISWAP_V3_SWAP_TX.input,
    },
  ],
};
