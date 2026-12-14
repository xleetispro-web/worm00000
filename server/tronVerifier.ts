import { getEffectiveRuntimeKeys } from './apiKeyVault.ts';

// Pure + live USDT (TRC-20) blockchain payment verification via TronGrid

export const USDT_TRC20_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

export interface Trc20TransferEvent {
  transaction_id?: string;
  block_timestamp?: number;
  from?: string;
  to?: string;
  value?: string;
  token_info?: {
    address?: string;
    symbol?: string;
    decimals?: number;
  };
}

export interface Trc20MatchResult {
  matched: boolean;
  txId?: string;
  amountUsdt?: number;
  blockTimestamp?: number;
}

/**
 * Pure deterministic matcher for incoming confirmed USDT (TRC-20) transfers.
 * Rejects already-claimed transactions, wrong contracts, wrong recipients,
 * transfers older than the checkout session, and underpaid transfers.
 */
export function matchIncomingTrc20Payment(
  transfers: Trc20TransferEvent[],
  params: {
    depositAddress: string;
    expectedAmountUsd: number;
    watchStartedAtMs: number;
    alreadyClaimedTxIds: Set<string>;
    toleranceRatio?: number;
  }
): Trc20MatchResult {
  const targetAddr = params.depositAddress.trim();
  if (!targetAddr || !Array.isArray(transfers) || transfers.length === 0) {
    return { matched: false };
  }

  const tolerance = params.toleranceRatio ?? 0.98;
  const minAmount = Math.max(0.01, params.expectedAmountUsd * tolerance);
  // Allow 60s clock skew between server start and block timestamp
  const earliestMs = params.watchStartedAtMs - 60_000;

  for (const tx of transfers) {
    const txId = String(tx.transaction_id || '').trim();
    if (!txId || params.alreadyClaimedTxIds.has(txId)) continue;

    const toAddr = String(tx.to || '').trim();
    if (toAddr !== targetAddr) continue;

    const contract = String(tx.token_info?.address || '').trim();
    if (contract && contract !== USDT_TRC20_CONTRACT) continue;

    const ts = Number(tx.block_timestamp || 0);
    if (!Number.isFinite(ts) || ts < earliestMs) continue;

    const decimals = Number(tx.token_info?.decimals ?? 6);
    const rawVal = Number(tx.value || 0);
    if (!Number.isFinite(rawVal) || rawVal <= 0) continue;
    const amountUsdt = rawVal / Math.pow(10, Number.isFinite(decimals) ? decimals : 6);

    if (amountUsdt >= minAmount) {
      return {
        matched: true,
        txId,
        amountUsdt,
        blockTimestamp: ts,
      };
    }
  }

  return { matched: false };
}

/**
 * Fetches confirmed incoming TRC-20 USDT transfers for the official deposit address
 * from TronGrid's official HTTPS endpoint (hardcoded host to prevent SSRF).
 */
export async function checkTronGridForUsdtPayment(params: {
  depositAddress: string;
  expectedAmountUsd: number;
  watchStartedAtMs: number;
  alreadyClaimedTxIds: Set<string>;
}): Promise<Trc20MatchResult> {
  const addr = params.depositAddress.trim();
  // Basic TRON Base58 address sanity check (starts with T, 34 alphanumeric chars)
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)) {
    return { matched: false };
  }

  const url = `https://api.trongrid.io/v1/accounts/${encodeURIComponent(
    addr
  )}/transactions/trc20?only_confirmed=true&only_to=true&limit=20&contract_address=${USDT_TRC20_CONTRACT}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const tronKey = getEffectiveRuntimeKeys().tronGridApiKey;
  if (tronKey) {
    headers['TRON-PRO-API-KEY'] = tronKey;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return { matched: false };
    const payload = (await res.json()) as { data?: Trc20TransferEvent[] };
    const transfers = Array.isArray(payload.data) ? payload.data : [];
    return matchIncomingTrc20Payment(transfers, params);
  } catch {
    return { matched: false };
  } finally {
    clearTimeout(timeout);
  }
}
