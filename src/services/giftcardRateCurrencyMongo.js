'use strict';
const { randomUUID } = require('node:crypto');
const currencyCodes = typeof Intl.supportedValuesOf === 'function' ? new Set(Intl.supportedValuesOf('currency')) : new Set();
const validCurrencyCode = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value) && currencyCodes.has(value);

// This records a staff-verified denomination only. It never changes a rate or
// infers one from country, and the caller must check Rate.canUpdate.
function createGiftcardRateCurrencyMongo({ client, rates, audits, now = () => new Date() }) {
  if (!client || !rates || !audits || typeof now !== 'function') throw new TypeError('Currency storage required');
  return async function label({ rateId, currency, reviewedBy }) {
    if (rateId == null || !validCurrencyCode(currency) ||
        typeof reviewedBy !== 'string' || !reviewedBy || reviewedBy.length > 128) throw new TypeError('Invalid currency review');
    const session = client.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        const rate = await rates.findOne({ _id: rateId, type: 'sell-giftcard' }, { session });
        if (!rate) { result = { status: 'unavailable' }; return; }
        if (rate.sourceCurrency === currency) { result = { status: 'unchanged' }; return; }
        const at = now();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw new Error('Invalid server time');
        const prior = Object.hasOwn(rate, 'sourceCurrency') ? rate.sourceCurrency : { $exists: false };
        const changed = await rates.updateOne({ _id: rateId, type: 'sell-giftcard', sourceCurrency: prior },
          { $set: { sourceCurrency: currency } }, { session });
        if (changed.modifiedCount !== 1) throw new Error('Rate changed concurrently');
        await audits.insertOne({ _id: randomUUID(), type: 'giftcard_rate_currency_review', rateId: String(rateId),
          previousCurrency: typeof rate.sourceCurrency === 'string' ? rate.sourceCurrency : null, currency, reviewedBy, reviewedAt: at }, { session });
        result = { status: 'recorded', currency };
      });
      return result;
    } finally { await session.endSession(); }
  };
}
module.exports = { createGiftcardRateCurrencyMongo, validCurrencyCode };
