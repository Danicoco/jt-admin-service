'use strict';
const { createHash, randomUUID } = require('node:crypto');
const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
function toKobo(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000000000) return null;
  const kobo = Math.round(value * 100);
  return Number.isSafeInteger(kobo) && Math.abs(value - kobo / 100) < 1e-8 ? kobo : null;
}
const heldFilter = doc => Object.hasOwn(doc, 'pendingWithdrawal') ? doc.pendingWithdrawal : { $exists: false };

// Unmounted candidate. The caller must authenticate the customer and intent,
// or authenticate and authorize the staff reviewer. The balances collection is
// the dedicated v2 collection, never the legacy balance. No request credits a wallet.
function createReferralWithdrawalRequestsMongo({ client, balances, wallets, users, transactions, requests, audits, verifyPaymentEvidence = async () => false, now = () => new Date() }) {
  if (!client || !balances || !wallets || !users || !transactions || !requests || !audits || typeof verifyPaymentEvidence !== 'function' || typeof now !== 'function') throw new TypeError('Referral storage configuration required');
  async function transact(work) {
    const session = client.startSession();
    try { let result; await session.withTransaction(async () => { result = await work(session); }); return result; }
    finally { await session.endSession(); }
  }
  const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
  return {
    async request({ userId, intentId, amountKobo }) {
      if (!validId(userId) || !validId(intentId) || !Number.isSafeInteger(amountKobo) || amountKobo <= 0 || amountKobo > 100000000000) throw new TypeError('Invalid withdrawal');
      const requestId = digest('referral-withdrawal', userId, intentId);
      try {
        return await transact(async session => {
          const existing = await requests.findOne({ _id: requestId }, { session });
          if (existing) {
            if (existing.userId !== userId || existing.amountKobo !== amountKobo) throw new Error('Intent already used with different details');
            return { status: existing.status, requestId, replay: true };
          }
          const matches = await balances.find({ userId }, { session }).limit(2).toArray();
          if (matches.length !== 1) throw new Error('Unique referral balance required');
          const balance = matches[0], available = toKobo(balance.balance), held = toKobo(balance.pendingWithdrawal ?? 0);
          if (available == null || held == null || !Number.isSafeInteger(held + amountKobo)) throw new Error('Referral balance requires reconciliation');
          if (available < amountKobo) return { status: 'insufficient_balance' };
          const at = now();
          if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw new Error('Invalid server time');
          const updated = await balances.updateOne({ _id: balance._id, userId, balance: balance.balance, pendingWithdrawal: heldFilter(balance) },
            { $set: { balance: (available - amountKobo) / 100, pendingWithdrawal: (held + amountKobo) / 100 } }, { session });
          if (updated.modifiedCount !== 1) throw new Error('Referral balance changed concurrently');
          await requests.insertOne({ _id: requestId, userId, intentId, amountKobo, status: 'pending', createdAt: at }, { session });
          return { status: 'pending', requestId, referralBalance: (available - amountKobo) / 100 };
        });
      } catch (error) {
        if (error?.code === 11000) {
          const existing = await requests.findOne({ _id: requestId, userId });
          if (existing && existing.amountKobo === amountKobo) return { status: existing.status, requestId, replay: true };
        }
        throw error;
      }
    },
    async decide({ requestId, reviewedBy, decision, reason = '' }) {
      if (typeof requestId !== 'string' || !/^[a-f0-9]{64}$/.test(requestId) || !validId(reviewedBy) ||
          !['approved', 'rejected'].includes(decision) || typeof reason !== 'string' || reason.length > 500) throw new TypeError('Invalid withdrawal review');
      return transact(async session => {
        const req = await requests.findOne({ _id: requestId }, { session });
        if (!req) return { status: 'not_found' };
        if (req.status !== 'pending') return { status: req.status, replay: true };
        if (!validId(req.userId) || !Number.isSafeInteger(req.amountKobo) || req.amountKobo <= 0) throw new Error('Withdrawal requires reconciliation');
        const matches = await balances.find({ userId: req.userId }, { session }).limit(2).toArray();
        if (matches.length !== 1) throw new Error('Unique referral balance required');
        const balance = matches[0], available = toKobo(balance.balance), held = toKobo(balance.pendingWithdrawal), withdrawn = toKobo(balance.withdrawn);
        if (available == null || held == null || withdrawn == null || held < req.amountKobo) throw new Error('Referral balance requires reconciliation');
        const at = now();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw new Error('Invalid server time');
        let result;
        if (decision === 'rejected') {
          if (!Number.isSafeInteger(available + req.amountKobo)) throw new Error('Referral balance requires reconciliation');
          const changed = await balances.updateOne({ _id: balance._id, userId: req.userId, balance: balance.balance, pendingWithdrawal: balance.pendingWithdrawal },
            { $set: { balance: (available + req.amountKobo) / 100, pendingWithdrawal: (held - req.amountKobo) / 100 } }, { session });
          if (changed.modifiedCount !== 1) throw new Error('Referral balance changed concurrently');
          result = { status: 'rejected' };
        } else {
          // Fail closed even if called outside the HTTP controller. The verifier
          // must reread and guard trade, fraud and refund evidence in this same
          // transaction; a staff checkbox or an old snapshot is not enough.
          if (await verifyPaymentEvidence({ request: req, balance, reviewedBy, session, asOf: at }) !== true) return { status: 'review' };
          const user = await users.findOne({ _id: req.userId }, { session });
          if (!user || user.isActive === false || user.isDeleted === true ||
              (user.watchlistFlag != null && user.watchlistFlag.flagged !== false) ||
              (user.duplicateBvnFlag != null && user.duplicateBvnFlag.flagged !== false) ||
              (user.riskOverride != null && user.riskOverride.level !== 'low')) throw new Error('Customer requires review');
          const guarded = await users.updateOne({ _id: user._id }, { $inc: { referralWithdrawalGuard: 1 } }, { session });
          if (guarded.modifiedCount !== 1) throw new Error('Customer changed concurrently');
          const found = await wallets.find({ userId: req.userId }, { session }).limit(2).toArray();
          if (found.length !== 1) throw new Error('Unique customer wallet required');
          const wallet = found[0], before = toKobo(wallet.fiatBalance), transacted = toKobo(wallet.amountTransacted);
          if (wallet.isActive === false || before == null || transacted == null || !Number.isSafeInteger(before + req.amountKobo) ||
              !Number.isSafeInteger(transacted + req.amountKobo) || !Number.isSafeInteger(withdrawn + req.amountKobo)) throw new Error('Wallet requires review');
          const changed = await balances.updateOne({ _id: balance._id, userId: req.userId, pendingWithdrawal: balance.pendingWithdrawal, withdrawn: balance.withdrawn },
            { $set: { pendingWithdrawal: (held - req.amountKobo) / 100, withdrawn: (withdrawn + req.amountKobo) / 100 } }, { session });
          const credited = await wallets.updateOne({ _id: wallet._id, userId: req.userId, fiatBalance: wallet.fiatBalance, amountTransacted: wallet.amountTransacted, isActive: { $ne: false } },
            { $set: { fiatBalance: (before + req.amountKobo) / 100, amountTransacted: (transacted + req.amountKobo) / 100 } }, { session });
          if (changed.modifiedCount !== 1 || credited.modifiedCount !== 1) throw new Error('Balance changed concurrently');
          const reference = randomUUID();
          await transactions.insertOne({ reference, sender: 'JAMESTOWN_REFERRAL', senderKind: 'system', receiver: req.userId, receiverKind: 'user',
            type: 'NGN', amount: req.amountKobo / 100, status: 'completed', isComplete: true, paymentMode: 'wallet', category: 'referral', trxType: 'credit',
            balanceBefore: before / 100, balanceAfter: (before + req.amountKobo) / 100, idempotencyKey: req.intentId,
            beneficiary: 'Referral bonus', metadata: { transactionType: 'referral_bonus', description: 'Referral bonus withdrawal' }, createdAt: at }, { session });
          result = { status: 'approved', reference };
        }
        const updated = await requests.updateOne({ _id: requestId, status: 'pending' }, { $set: { ...result, reviewedBy, reviewedAt: at, reason } }, { session });
        if (updated.modifiedCount !== 1) throw new Error('Withdrawal changed concurrently');
        await audits.insertOne({ _id: randomUUID(), type: 'referral_withdrawal_review', requestId, userId: req.userId, decision, reviewedBy, reviewedAt: at, reason,
          evidenceReviewed: decision === 'approved' }, { session });
        return result;
      });
    },
  };
}
module.exports = { createReferralWithdrawalRequestsMongo, toKobo };
