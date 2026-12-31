'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReferralWithdrawalEvidence } = require('../src/services/referralWithdrawalEvidence');
const id = 'a'.repeat(64), reward = 'b'.repeat(64);
const query = rows => ({ limit(n) { return { async toArray() { return rows.slice(0, n); } }; } });
function fixture({ history = [reward], awards, cases = [] } = {}) {
  const records = awards ?? [{ _id: reward, friendId: 'friend', referrerId: 'owner', createdAt: new Date('2026-01-01'),
    qualifyingSales: [{ id: 'crypto:sale', kind: 'crypto_sale', usdCents: 20000, occurredAt: new Date('2026-01-01') }] }];
  return createReferralWithdrawalEvidence({ requests: { async findOne() { return { userId: 'owner' }; } },
    balances: { find() { return query([{ creditedRewardIds: history }]); } }, awards: { find() { return query(records); } },
    reversalCases: { find() { return query(cases); } } });
}
test('evidence includes qualifying sales and open cases but never authorizes payment', async () => {
  const result = await fixture({ cases: [{ awardId: reward }] })({ requestId: id });
  assert.equal(result.status, 'review');
  assert.deepEqual(result.reasons, ['open_reversal_case']);
  assert.equal(result.rewards[0].sales[0].usdCents, 20000);
  assert.equal(result.rewards[0].openReversalCases, 1);
});
test('missing, duplicated or unrelated reward history fails closed', async () => {
  for (const args of [{ history: [] }, { history: [reward, reward] }, { awards: [] },
    { awards: [{ _id: reward, friendId: 'other', referrerId: 'stranger' }] }]) {
    const result = await fixture(args)({ requestId: id });
    assert.equal(result.status, 'review');
    assert.deepEqual(result.rewards, []);
  }
});
