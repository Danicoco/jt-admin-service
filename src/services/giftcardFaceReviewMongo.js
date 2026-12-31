'use strict';

function faceCents(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 10000000) return null;
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) && Math.abs(value - cents / 100) < 1e-8 ? cents : null;
}

// Candidate for an authenticated and permission-checked admin endpoint.
// The actor comes from the server session, never from customer input.
function createGiftcardFaceReviewMongo({ client, cards, reviews, now = () => new Date() }) {
  if (!client || !cards || !reviews || typeof now !== 'function') throw new TypeError('Review storage required');
  return async function record({ cardId, reviewedBy, faceValueUsdCents, faceValueSourceMinor }) {
    const confirmedMinor = faceValueSourceMinor ?? faceValueUsdCents;
    if (cardId == null || typeof reviewedBy !== 'string' || !reviewedBy || reviewedBy.length > 128 ||
        !Number.isSafeInteger(confirmedMinor) || confirmedMinor <= 0) throw new TypeError('Invalid review');
    const id = String(cardId);
    const session = client.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        const card = await cards.findOne({ _id: cardId }, { session });
        if (!card || !['pending', 'processing'].includes(card.status) || !['catalog-v1', 'catalog-legacy-v1', 'catalog-observed-v1'].includes(card.verifiedPricing?.version) ||
            typeof card.verifiedPricing?.sourceCurrency !== 'string' || !/^[A-Z]{3}$/.test(card.verifiedPricing.sourceCurrency) ||
            (faceValueSourceMinor == null && card.verifiedPricing.sourceCurrency !== 'USD') || typeof card.verifiedPricing?.rateId !== 'string' ||
            !card.verifiedPricing.rateId || !Number.isSafeInteger(card.verifiedPricing.payoutKobo) || card.verifiedPricing.payoutKobo <= 0 ||
            !(card.createdAt instanceof Date) || !Number.isFinite(card.createdAt.getTime())) { result = { status: 'unavailable' }; return; }
        const cents = faceCents(card.amount), quantity = Number(card.quantity);
        if (!cents || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000 ||
            !Number.isSafeInteger(cents * quantity) || cents * quantity !== confirmedMinor) { result = { status: 'mismatch' }; return; }
        const previous = await reviews.findOne({ _id: id }, { session });
        if (previous) {
          result = previous.verified === true && (previous.faceValueSourceMinor ?? previous.faceValueUsdCents) === confirmedMinor &&
            (previous.sourceCurrency == null || previous.sourceCurrency === card.verifiedPricing.sourceCurrency)
            ? { status: 'already_recorded' } : { status: 'review_conflict' };
          return;
        }
        const timestamp = now();
        if (!(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime()) || timestamp < card.createdAt) throw new Error('Invalid server time');
        const guarded = await cards.updateOne({ _id: cardId, status: card.status, amount: card.amount, quantity: card.quantity,
          'verifiedPricing.version': card.verifiedPricing.version, 'verifiedPricing.sourceCurrency': card.verifiedPricing.sourceCurrency,
          'verifiedPricing.rateId': card.verifiedPricing.rateId, 'verifiedPricing.payoutKobo': card.verifiedPricing.payoutKobo },
        { $inc: { faceReviewGuard: 1 } }, { session });
        if (guarded.modifiedCount !== 1) throw new Error('Card changed concurrently');
        await reviews.insertOne({ _id: id, cardId: id, verified: true, sourceCurrency: card.verifiedPricing.sourceCurrency,
          faceValueSourceMinor: confirmedMinor, ...(card.verifiedPricing.sourceCurrency === 'USD' ? { faceValueUsdCents: confirmedMinor } : {}), reviewedBy, reviewedAt: timestamp }, { session });
        result = { status: 'recorded' };
      });
      return result;
    } catch (error) {
      if (error?.code === 11000) {
        const existing = await reviews.findOne({ _id: id });
        const current = await cards.findOne({ _id: cardId });
        const currency = current?.verifiedPricing?.sourceCurrency;
        if (existing?.verified === true && (existing.faceValueSourceMinor ?? existing.faceValueUsdCents) === confirmedMinor &&
            (existing.sourceCurrency === currency || (existing.sourceCurrency == null && currency === 'USD'))) return { status: 'already_recorded' };
      }
      throw error;
    } finally { await session.endSession(); }
  };
}
module.exports = { createGiftcardFaceReviewMongo };
