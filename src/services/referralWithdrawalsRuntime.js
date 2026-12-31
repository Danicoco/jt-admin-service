'use strict';
const { createReferralWithdrawalRequestsMongo } = require('./referralWithdrawalMongo');
const { createReferralWithdrawalEvidence } = require('./referralWithdrawalEvidence');
const { createReferralProvisionalEvidenceMongo } = require('./referralProvisionalEvidenceMongo');
const { createReferralPaymentEvidenceGuardMongo } = require('./referralPaymentEvidenceGuardMongo');
const { createReferralPaymentEvidenceVerifier } = require('./referralPaymentEvidenceVerifier');
function referralWithdrawalsRuntime() {
  const { db } = require('../utils/mongoDb');
  if (db.readyState !== 1 || !db.db) throw new Error('Database unavailable');
  const collection = name => db.db.collection(name);
  const requests = collection('referral_withdrawal_requests_v2');
  const evidenceStores = { users: collection('users'), attributions: collection('referral_attributions_v2'),
    invitations: collection('referral_invitations_v2'), transactions: collection('transactions'), giftcards: collection('giftcards'),
    faceReviews: collection('giftcard_face_reviews') };
  const awards = collection('referral_awards_v2'), reversalCases = collection('referral_reversal_cases_v2');
  let verifyPaymentEvidence;
  if (process.env.REFERRAL_PROVISIONAL_VERIFIER_ENABLED === 'true') {
    const evidenceReader = createReferralProvisionalEvidenceMongo(evidenceStores);
    const guardEvidence = createReferralPaymentEvidenceGuardMongo({ awards, ...evidenceStores });
    verifyPaymentEvidence = createReferralPaymentEvidenceVerifier({ awards, reversalCases, evaluate: evidenceReader.evaluate, guardEvidence });
  }
  const withdrawals = createReferralWithdrawalRequestsMongo({ client: db.getClient(), requests,
    balances: db.db.collection('referral_balances_v2'), wallets: db.db.collection('wallets'), users: db.db.collection('users'),
    transactions: db.db.collection('transactions'), audits: db.db.collection('referral_withdrawal_audits_v2'), ...(verifyPaymentEvidence ? { verifyPaymentEvidence } : {}) });
  const evidence = createReferralWithdrawalEvidence({ requests, balances: db.db.collection('referral_balances_v2'),
    awards, reversalCases });
  return { requests, withdrawals, evidence };
}
module.exports = { referralWithdrawalsRuntime };
