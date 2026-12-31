'use strict';
const { createGiftcardFaceReviewMongo } = require('./giftcardFaceReviewMongo');
async function recordGiftcardFaceReview({ cardId, reviewedBy, faceValueUsdCents, faceValueSourceMinor, sourceCurrency }) {
  const mongoose = require('mongoose');
  const { db } = require('../utils/mongoDb');
  if (db.readyState !== 1 || !db.db) throw new Error('Database unavailable');
  if (typeof cardId !== 'string' || !/^[a-f0-9]{24}$/i.test(cardId) || !mongoose.Types.ObjectId.isValid(cardId)) return { status: 'unavailable' };
  const record = createGiftcardFaceReviewMongo({ client: db.getClient(), cards: db.db.collection('giftcards'),
    reviews: db.db.collection('giftcard_face_reviews') });
  return record({ cardId: new mongoose.Types.ObjectId(cardId), reviewedBy, faceValueUsdCents, faceValueSourceMinor, sourceCurrency });
}
module.exports = { recordGiftcardFaceReview };
