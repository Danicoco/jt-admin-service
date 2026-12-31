'use strict';
const { createReferralProvisionalEvidenceMongo } = require('./referralProvisionalEvidenceMongo');
const { createReferralSlotReviewMongo } = require('./referralSlotReviewMongo');
function referralSlotReviewRuntime() {
  const { db } = require('../utils/mongoDb');
  if (db.readyState !== 1 || !db.db) throw new Error('Database unavailable');
  const c = name => db.db.collection(name), client = db.getClient();
  const collections = { users: c('users'), invitations: c('referral_invitations_v2'), attributions: c('referral_attributions_v2'),
    transactions: c('transactions'), giftcards: c('giftcards'), faceReviews: c('giftcard_face_reviews') };
  const slots = c('referral_slots_v2');
  const evidence = createReferralProvisionalEvidenceMongo(collections);
  const release = createReferralSlotReviewMongo({ client, slots, audits: c('referral_slot_audits_v2'), collections, evaluate: evidence.evaluate });
  return {
    slots, release,
    async inspect(slotId) {
      if (typeof slotId !== 'string' || !/^[a-f0-9]{64}$/.test(slotId)) throw new TypeError('Invalid slot');
      const session = client.startSession();
      try {
        let result;
        await session.withTransaction(async () => {
          const slot = await slots.findOne({ _id: slotId, status: 'pending' }, { session });
          if (!slot) { result = null; return; }
          const checked = await evidence.evaluate({ referrerId: slot.referrerId, friendId: slot.friendId, slot: slot.slotNumber, asOf: new Date(), session });
          result = { slotId, referrerId: slot.referrerId, friendId: slot.friendId, slotNumber: slot.slotNumber, deadline: slot.deadline,
            status: checked.status, reasons: checked.reasons || [], totalUsdCents: checked.totalUsdCents ?? null, sales: checked.sales || [] };
        });
        return result;
      } finally { await session.endSession(); }
    },
  };
}
module.exports = { referralSlotReviewRuntime };
