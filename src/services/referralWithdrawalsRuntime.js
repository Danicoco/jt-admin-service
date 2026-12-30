'use strict';
const { createReferralWithdrawalRequestsMongo } = require('./referralWithdrawalMongo');
function referralWithdrawalsRuntime() {
  const { db } = require('../utils/mongoDb');
  if (db.readyState !== 1 || !db.db) throw new Error('Database unavailable');
  const requests = db.db.collection('referral_withdrawal_requests_v2');
  const withdrawals = createReferralWithdrawalRequestsMongo({ client: db.getClient(), requests,
    balances: db.db.collection('referral_balances_v2'), wallets: db.db.collection('wallets'), users: db.db.collection('users'),
    transactions: db.db.collection('transactions'), audits: db.db.collection('referral_withdrawal_audits_v2') });
  return { requests, withdrawals };
}
module.exports = { referralWithdrawalsRuntime };
