import type { Address, TxType, DecodedTransfer, DecodedApproval, DecodedSwap } from './types.js';

// Function selectors for common contract interactions
export const SELECTORS = {
  ERC20_TRANSFER: '0xa9059cbb',
  ERC20_APPROVAL: '0x095ea7b3',
  UNISWAP_V2_SWAP_EXACT_TOKENS_FOR_TOKENS: '0x38ed1739',
  UNISWAP_V2_SWAP_EXACT_ETH_FOR_TOKENS: '0x7ff36ab5',
  UNISWAP_V2_SWAP_TOKENS_FOR_EXACT_ETH: '0x18cbafe5',
  UNISWAP_V2_SWAP_EXACT_TOKENS_FOR_ETH: '0x18cbafe5',
  UNISWAP_V2_SWAP_ETH_FOR_EXACT_TOKENS: '0xfb3bdb41',
  UNISWAP_V2_SWAP_TOKENS_FOR_EXACT_TOKENS: '0x8803dbee',
  UNISWAP_V3_EXACT_INPUT_SINGLE: '0x414bf389',
  UNISWAP_V3_EXACT_INPUT: '0xc04b8d59',
  UNISWAP_V3_EXACT_OUTPUT_SINGLE: '0xdb3e2198',
  UNISWAP_V3_EXACT_OUTPUT: '0xf28c0498',
  // Uniswap Universal Router
  UNISWAP_UNIVERSAL_EXECUTE: '0x3593564c',
} as const;

const UNISWAP_SWAP_SELECTORS: ReadonlySet<string> = new Set<string>([
  SELECTORS.UNISWAP_V2_SWAP_EXACT_TOKENS_FOR_TOKENS,
  SELECTORS.UNISWAP_V2_SWAP_EXACT_ETH_FOR_TOKENS,
  SELECTORS.UNISWAP_V2_SWAP_TOKENS_FOR_EXACT_ETH,
  SELECTORS.UNISWAP_V2_SWAP_ETH_FOR_EXACT_TOKENS,
  SELECTORS.UNISWAP_V2_SWAP_TOKENS_FOR_EXACT_TOKENS,
  SELECTORS.UNISWAP_V3_EXACT_INPUT_SINGLE,
  SELECTORS.UNISWAP_V3_EXACT_INPUT,
  SELECTORS.UNISWAP_V3_EXACT_OUTPUT_SINGLE,
  SELECTORS.UNISWAP_V3_EXACT_OUTPUT,
  SELECTORS.UNISWAP_UNIVERSAL_EXECUTE,
]);

export interface RawTx {
  hash: string;
  from: Address;
  to: Address | null;
  value: bigint;
  input: string;
  gasUsed?: bigint;
}

export interface DecodedTx {
  txType: TxType;
  decodedData: DecodedTransfer | DecodedApproval | DecodedSwap | null;
}

function getSelector(input: string): string {
  return input.slice(0, 10).toLowerCase();
}

function decodeAddress(hex: string, offset: number): Address {
  // ABI-encoded address is 32 bytes, last 20 bytes are the address
  return `0x${hex.slice(offset + 24, offset + 64)}` as Address;
}

function decodeBigInt(hex: string, offset: number): bigint {
  return BigInt(`0x${hex.slice(offset, offset + 64)}`);
}

export function decodeTransaction(tx: RawTx): DecodedTx {
  const { to, value, input } = tx;

  // Pure ETH transfer: no calldata (or empty), non-zero value
  if (!to) {
    return { txType: 'unknown', decodedData: null };
  }

  if (!input || input === '0x' || input === '') {
    if (value > 0n) {
      const decoded: DecodedTransfer = { to, value };
      return { txType: 'eth_transfer', decodedData: decoded };
    }
    return { txType: 'unknown', decodedData: null };
  }

  if (input.length < 10) {
    return { txType: 'unknown', decodedData: null };
  }

  const selector = getSelector(input);
  const calldata = input.slice(10); // strip 0x + selector

  if (selector === SELECTORS.ERC20_TRANSFER) {
    // transfer(address to, uint256 value)
    if (calldata.length >= 128) {
      const decodedTo = decodeAddress(calldata, 0);
      const decodedValue = decodeBigInt(calldata, 64);
      const decoded: DecodedTransfer = {
        to: decodedTo,
        value: decodedValue,
        tokenAddress: to,
      };
      return { txType: 'erc20_transfer', decodedData: decoded };
    }
  }

  if (selector === SELECTORS.ERC20_APPROVAL) {
    // approve(address spender, uint256 value)
    if (calldata.length >= 128) {
      const spender = decodeAddress(calldata, 0);
      const decodedValue = decodeBigInt(calldata, 64);
      const decoded: DecodedApproval = {
        spender,
        value: decodedValue,
        tokenAddress: to,
      };
      return { txType: 'erc20_approval', decodedData: decoded };
    }
  }

  if (UNISWAP_SWAP_SELECTORS.has(selector)) {
    const decoded: DecodedSwap = { router: to };
    return { txType: 'uniswap_swap', decodedData: decoded };
  }

  return { txType: 'unknown', decodedData: null };
}
