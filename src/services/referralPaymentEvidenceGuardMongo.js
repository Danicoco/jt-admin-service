'use strict';

// Must be called within the same transaction as the payment. MongoDB write
// conflicts force a retry if one of these exact documents changes concurrently.
// This cannot prove that a missing reversal document does not exist, nor does
// it establish coverage of uninstrumented external writers.
function createReferralPaymentEvidenceGuardMongo({ awards, users, attributions, invitations, transactions, giftcards, faceReviews }) {
  const collections = { awards, users, attributions, invitations, transactions, giftcards, faceReviews };
  if (Object.values(collections).some(v => !v)) throw new TypeError('Guard collections required');
  return async function guard({ award, result, session }) {
    if (!session || !award?._id || !Array.isArray(result?._guards) || !result._guards.length || result._guards.length > 1000) return false;
    const guards = [['awards', award._id], ...result._guards], seen = new Set();
    for (const [name, id] of guards) {
      if (!Object.hasOwn(collections, name) || id == null) return false;
      const key = `${name}:${String(id)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const changed = await collections[name].updateOne({ _id: id }, { $inc: { referralPaymentGuard: 1 } }, { session });
      if (changed.modifiedCount !== 1) return false;
    }
    return true;
  };
}
module.exports = { createReferralPaymentEvidenceGuardMongo };
