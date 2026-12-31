'use strict';

// Read-only review aid. It does not authorize or prove eligibility for payment.
// A caller must enforce administrator permissions before exposing this data.
function createReferralWithdrawalEvidence({ requests, balances, awards, reversalCases }) {
  if (!requests || !balances || !awards || !reversalCases) throw new TypeError('Evidence storage required');
  return async function evidence({ requestId }) {
    if (typeof requestId !== 'string' || !/^[a-f0-9]{64}$/.test(requestId)) throw new TypeError('Invalid request');
    const request = await requests.findOne({ _id: requestId, status: 'pending' });
    if (!request) return null;
    const found = await balances.find({ userId: request.userId }).limit(2).toArray();
    if (found.length !== 1 || !Array.isArray(found[0].creditedRewardIds) || found[0].creditedRewardIds.length > 100 ||
        found[0].creditedRewardIds.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) ||
        new Set(found[0].creditedRewardIds).size !== found[0].creditedRewardIds.length) {
      return { status: 'review', reasons: ['reward_history_unavailable'], rewards: [] };
    }
    const ids = found[0].creditedRewardIds;
    if (!ids.length) return { status: 'review', reasons: ['reward_history_unavailable'], rewards: [] };
    const records = await awards.find({ _id: { $in: ids } }).limit(101).toArray();
    if (records.length !== ids.length || records.some(a => !ids.includes(a._id) ||
      (a.friendId !== request.userId && a.referrerId !== request.userId))) {
      return { status: 'review', reasons: ['reward_history_unavailable'], rewards: [] };
    }
    const cases = await reversalCases.find({ awardId: { $in: ids }, status: 'open' }).limit(101).toArray();
    if (cases.length > 100) return { status: 'review', reasons: ['too_many_open_cases'], rewards: [] };
    const rewards = [];
    for (const award of records) {
      if (typeof award.friendId !== 'string' || typeof award.referrerId !== 'string' || !Array.isArray(award.qualifyingSales) ||
          award.qualifyingSales.length === 0 || award.qualifyingSales.length > 1000 || award.qualifyingSales.some(s =>
            typeof s.id !== 'string' || !['crypto_sale', 'giftcard_sale'].includes(s.kind) ||
            !Number.isSafeInteger(s.usdCents) || s.usdCents <= 0 || !(s.occurredAt instanceof Date) || !Number.isFinite(s.occurredAt.getTime()))) {
        return { status: 'review', reasons: ['trade_evidence_unavailable'], rewards: [] };
      }
      rewards.push({ id: award._id, friendId: award.friendId, referrerId: award.referrerId,
        recordedAt: award.createdAt, openReversalCases: cases.filter(c => c.awardId === award._id).length,
        sales: award.qualifyingSales.map(s => ({ id: s.id, kind: s.kind, usdCents: s.usdCents, occurredAt: s.occurredAt })) });
    }
    return { status: 'review', reasons: cases.length ? ['open_reversal_case'] : [], rewards };
  };
}
module.exports = { createReferralWithdrawalEvidence };
