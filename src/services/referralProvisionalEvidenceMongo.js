'use strict';

const { createHash } = require('node:crypto');
const { cryptoSaleEvidence } = require('./referralCryptoEvidence');
const { giftcardSaleEvidence } = require('./referralGiftcardEvidence');
const { provisionalReferralQualification } = require('./referralProvisionalQualification');
const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Read-only candidate: existing trade writers do not establish complete
// history. Results must never be used as authorization for a wallet credit.
function createReferralProvisionalEvidenceMongo({ users, invitations, attributions, transactions, giftcards, faceReviews }) {
  if ([users, invitations, attributions, transactions, giftcards, faceReviews].some(x => !x)) throw new TypeError('Evidence collections required');
  return {
    async evaluate({ referrerId, friendId, slot, asOf, session }) {
      if (!session || typeof referrerId !== 'string' || typeof friendId !== 'string' || !referrerId || !friendId ||
          referrerId === friendId || !Number.isInteger(slot) || slot < 1 || slot > 5 ||
          !(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) throw new TypeError('Invalid evidence request');
      const attribution = await attributions.findOne({ _id: digest('bread-v1', friendId), referrerId, friendId, slotNumber: slot }, { session });
      const invite = attribution?.invitationId && await invitations.findOne({ _id: attribution.invitationId, referrerId, friendId, slotNumber: slot, status: 'claimed' }, { session });
      const friend = await users.findOne({ _id: friendId }, { session });
      const referrer = await users.findOne({ _id: referrerId }, { session });
      if (!friend || !referrer || !invite || !(friend.createdAt instanceof Date) || !Number.isFinite(friend.createdAt.getTime()) ||
          !(invite.createdAt instanceof Date) || !Number.isFinite(invite.createdAt.getTime()) ||
          !(attribution.signupAt instanceof Date) || attribution.signupAt.getTime() !== friend.createdAt.getTime() ||
          invite.createdAt > friend.createdAt || friend.createdAt > asOf || friend.referredBy != null) return { status: 'review', reasons: ['invalid_attribution'] };
      const guards = [['users', friend._id], ['users', referrer._id], ['attributions', attribution._id], ['invitations', invite._id]];
      const from = friend.createdAt, to = new Date(from.getTime() + 30 * 86400000);
      const crypto = await transactions.find({ sender: friendId, type: 'CRYPTO', crytoType: 'sell', createdAt: { $gte: from, $lt: to } }, { session }).limit(201).toArray();
      const cards = await giftcards.find({ 'user.id': friendId, createdAt: { $gte: from, $lt: to } }, { session }).limit(201).toArray();
      if (crypto.length > 200 || cards.length > 200) return { status: 'review', reasons: ['too_many_records'] };
      const sales = [];
      const add = mapped => {
        if (mapped.status !== 'mapped') return false;
        const s = mapped.sale;
        sales.push({ ...s, occurredAt: new Date(s.occurredAt), valueKnown: s.usdVerified === true });
        return true;
      };
      for (const row of crypto) {
        if (!add(cryptoSaleEvidence(row, friendId))) return { status: 'review', reasons: ['unclear_trade_evidence'] };
        guards.push(['transactions', row._id]);
      }
      for (const card of cards) {
        guards.push(['giftcards', card._id]);
        let ledger = null, review = null;
        if (card.status === 'completed') {
          const link = card.verifiedPricing?.version === 'catalog-observed-v1' ? { 'metadata._id': card._id } : { 'metadata.giftCardId': String(card._id) };
          const records = await transactions.find({ receiver: friendId, isGiftCard: true, 'metadata.transactionType': 'sell', ...link }, { session }).limit(2).toArray();
          if (records.length !== 1) return { status: 'review', reasons: ['unclear_trade_evidence'] };
          ledger = records[0];
          review = await faceReviews.findOne({ _id: String(card._id) }, { session });
          guards.push(['transactions', ledger._id]);
          if (review) guards.push(['faceReviews', review._id]);
        }
        if (!add(giftcardSaleEvidence(card, ledger, review, friendId))) return { status: 'review', reasons: ['unclear_trade_evidence'] };
      }
      const result = provisionalReferralQualification({ friend, referrer, signedUpAt: from, asOf, sales, evidenceComplete: false });
      return { ...result, signedUpAt: from, invitedAt: invite.createdAt, _guards: guards };
    },
  };
}
module.exports = { createReferralProvisionalEvidenceMongo };
