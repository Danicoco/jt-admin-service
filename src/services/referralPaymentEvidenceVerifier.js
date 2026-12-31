'use strict';
const terms = require('./newReferralTerms');
const { toKobo } = require('./referralWithdrawalMongo');

// Payment-time candidate. `evaluate` must re-read the current accounts,
// attribution, qualifying sales and reversals from server-owned collections.
// `guardEvidence` must lock all relevant documents within this same session.
// A UI acknowledgement, previously displayed report or client claim alone is
// deliberately insufficient. Nothing here writes to customer wallets.
function createReferralPaymentEvidenceVerifier({ awards, reversalCases, evaluate, guardEvidence }) {
  if (!awards || !reversalCases || typeof evaluate !== 'function' || typeof guardEvidence !== 'function') throw new TypeError('Payment evidence dependencies required');
  return async function verify({ request, balance, reviewedBy, session, asOf }) {
    const ids = balance?.creditedRewardIds;
    if (!session || !(asOf instanceof Date) || !Number.isFinite(asOf.getTime()) ||
        typeof reviewedBy !== 'string' || !reviewedBy || typeof request?.userId !== 'string' ||
        !Array.isArray(ids) || ids.length === 0 || ids.length > 100 ||
        ids.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) || new Set(ids).size !== ids.length) return false;
    const available = toKobo(balance.balance), held = toKobo(balance.pendingWithdrawal), withdrawn = toKobo(balance.withdrawn);
    if ([available, held, withdrawn].some(v => v == null) || !Number.isSafeInteger(request.amountKobo) || request.amountKobo <= 0 ||
        request.amountKobo > held || available + held + withdrawn !== ids.length * terms.referrerRewardKobo) return false;
    const found = await awards.find({ _id: { $in: ids } }, { session }).limit(101).toArray();
    if (found.length !== ids.length || new Set(found.map(a => a._id)).size !== ids.length) return false;
    const cases = await reversalCases.find({ awardId: { $in: ids }, status: 'open' }, { session }).limit(1).toArray();
    if (cases.length) return false;
    for (const award of found) {
      if (!ids.includes(award._id) || award.status !== 'provisional' || award.amountKobo !== terms.totalRewardKobo ||
          (request.userId !== award.friendId && request.userId !== award.referrerId) ||
          typeof award.friendId !== 'string' || typeof award.referrerId !== 'string' || award.friendId === award.referrerId ||
          !Number.isInteger(award.slot) || award.slot < 1 || award.slot > 5 ||
          !Array.isArray(award.qualifyingSales) || !award.qualifyingSales.length || award.qualifyingSales.length > 1000) return false;
      const result = await evaluate({ friendId: award.friendId, referrerId: award.referrerId, slot: award.slot, asOf, session });
      if (result?.status !== 'provisional' || result.manualReviewRequired !== true || !Array.isArray(result.sales)) return false;
      const current = new Map(result.sales.map(s => [s.id, s]));
      if (current.size !== result.sales.length) return false;
      for (const sale of award.qualifyingSales) {
        const live = current.get(sale?.id);
        if (!live || live.kind !== sale.kind || live.usdCents !== sale.usdCents ||
            !(live.occurredAt instanceof Date) || !(sale.occurredAt instanceof Date) ||
            live.occurredAt.getTime() !== sale.occurredAt.getTime()) return false;
      }
      // This guard must also protect the award against the reversal-case writer.
      if (await guardEvidence({ award, result, request, reviewedBy, session }) !== true) return false;
    }
    return true;
  };
}
module.exports = { createReferralPaymentEvidenceVerifier };
