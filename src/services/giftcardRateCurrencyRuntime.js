'use strict';
const { createGiftcardRateCurrencyMongo } = require('./giftcardRateCurrencyMongo');
async function recordGiftcardRateCurrency({ rateId, currency, reviewedBy }) {
  const mongoose = require('mongoose');
  const { db } = require('../utils/mongoDb');
  if (db.readyState !== 1 || !db.db) throw new Error('Database unavailable');
  if (typeof rateId !== 'string' || !/^[a-f0-9]{24}$/i.test(rateId)) return { status: 'unavailable' };
  const label = createGiftcardRateCurrencyMongo({ client: db.getClient(), rates: db.db.collection('rates'), audits: db.db.collection('giftcard_rate_currency_audits') });
  return label({ rateId: new mongoose.Types.ObjectId(rateId), currency, reviewedBy });
}
module.exports = { recordGiftcardRateCurrency };
