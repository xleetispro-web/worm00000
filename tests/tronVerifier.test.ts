import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchIncomingTrc20Payment,
  USDT_TRC20_CONTRACT,
  type Trc20TransferEvent,
} from '../server/tronVerifier';

const DEPOSIT_ADDR = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
const WATCH_START = 1_780_000_000_000;

function makeTransfer(overrides: Partial<Trc20TransferEvent> = {}): Trc20TransferEvent {
  return {
    transaction_id: 'a'.repeat(64),
    block_timestamp: WATCH_START + 15_000,
    from: 'TFromAddress1111111111111111111111',
    to: DEPOSIT_ADDR,
    value: String(89_000_000), // 89.000000 USDT (6 decimals)
    token_info: {
      address: USDT_TRC20_CONTRACT,
      symbol: 'USDT',
      decimals: 6,
    },
    ...overrides,
  };
}

test('matchIncomingTrc20Payment matches a valid confirmed USDT transfer meeting expected amount', () => {
  const result = matchIncomingTrc20Payment([makeTransfer()], {
    depositAddress: DEPOSIT_ADDR,
    expectedAmountUsd: 89,
    watchStartedAtMs: WATCH_START,
    alreadyClaimedTxIds: new Set<string>(),
  });
  assert.equal(result.matched, true);
  assert.equal(result.txId, 'a'.repeat(64));
  assert.equal(result.amountUsdt, 89);
});

test('matchIncomingTrc20Payment rejects underpaid transfers, wrong contract, stale timestamps, and replay TxIDs', () => {
  // Underpaid (50 USDT for $89 plan)
  assert.equal(
    matchIncomingTrc20Payment([makeTransfer({ value: String(50_000_000) })], {
      depositAddress: DEPOSIT_ADDR,
      expectedAmountUsd: 89,
      watchStartedAtMs: WATCH_START,
      alreadyClaimedTxIds: new Set<string>(),
    }).matched,
    false
  );

  // Spoofed token contract
  assert.equal(
    matchIncomingTrc20Payment(
      [
        makeTransfer({
          token_info: { address: 'TFakeContractAddress11111111111111', symbol: 'USDT', decimals: 6 },
        }),
      ],
      {
        depositAddress: DEPOSIT_ADDR,
        expectedAmountUsd: 89,
        watchStartedAtMs: WATCH_START,
        alreadyClaimedTxIds: new Set<string>(),
      }
    ).matched,
    false
  );

  // Stale transfer older than checkout watch start (> 60s skew)
  assert.equal(
    matchIncomingTrc20Payment([makeTransfer({ block_timestamp: WATCH_START - 120_000 })], {
      depositAddress: DEPOSIT_ADDR,
      expectedAmountUsd: 89,
      watchStartedAtMs: WATCH_START,
      alreadyClaimedTxIds: new Set<string>(),
    }).matched,
    false
  );

  // Replay protection: already claimed TxID
  assert.equal(
    matchIncomingTrc20Payment([makeTransfer()], {
      depositAddress: DEPOSIT_ADDR,
      expectedAmountUsd: 89,
      watchStartedAtMs: WATCH_START,
      alreadyClaimedTxIds: new Set<string>(['a'.repeat(64)]),
    }).matched,
    false
  );
});
