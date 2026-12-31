'use strict';
const { moneyMinor } = require('./giftcardSaleQuote');
const { referralGiftcardUsdCents } = require('./referralGiftcardBenchmark');

// Read-only candidate. A trusted staff-review record must be written by an
// authenticated server; client claims and currency guesses are not evidence.
function giftcardSaleEvidence(card, ledger, review, userId) {
  if (!card || typeof userId !== 'string' || !userId || card.user?.id !== userId || card._id == null ||
      !(card.createdAt instanceof Date) || !Number.isFinite(card.createdAt.getTime())) return { status: 'review' };
  const base = { id: `giftcard:${String(card._id)}`, userId, kind: 'giftcard_sale', status: card.status, occurredAt: card.createdAt.toISOString() };
  if (['pending', 'processing'].includes(card.status)) return { status: 'mapped', sale: base };
  if (card.status === 'declined') return { status: 'mapped', sale: base };
  const observed = card.verifiedPricing?.version === 'catalog-observed-v1';
  const completedAt = observed ? ledger?.createdAt : card.completedAt;
  if (card.status !== 'completed' || !(completedAt instanceof Date) || !Number.isFinite(completedAt.getTime()) ||
      completedAt < card.createdAt || !['catalog-v1', 'catalog-legacy-v1', 'catalog-observed-v1'].includes(card.verifiedPricing?.version) ||
      !Number.isSafeInteger(card.verifiedPricing.payoutKobo) ||
      card.verifiedPricing.payoutKobo <= 0 || review?.verified !== true || review?.cardId !== String(card._id) ||
      typeof review.reviewedBy !== 'string' || !review.reviewedBy || !(review.reviewedAt instanceof Date) ||
      !Number.isFinite(review.reviewedAt.getTime()) || review.reviewedAt < card.createdAt || review.reviewedAt > completedAt) return { status: 'review' };
  const faceMinor = moneyMinor(card.amount), quantity = Number(card.quantity);
  const quotedCurrency = card.verifiedPricing.sourceCurrency;
  const currency = quotedCurrency ?? review.sourceCurrency;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      (quotedCurrency != null && review.sourceCurrency != null && quotedCurrency !== review.sourceCurrency) ||
      (quotedCurrency == null && review.sourceCurrency !== currency)) return { status: 'review' };
  const confirmedMinor = review.faceValueSourceMinor ?? (currency === 'USD' ? review.faceValueUsdCents : null);
  if (!faceMinor || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000 ||
      !Number.isSafeInteger(faceMinor * quantity) || faceMinor * quantity !== confirmedMinor ||
      (review.sourceCurrency != null && review.sourceCurrency !== currency) || (currency !== 'USD' && review.sourceCurrency !== currency)) return { status: 'review' };
  if (observed && (!(card.verifiedPricing.quotedAt instanceof Date) || !Number.isFinite(card.verifiedPricing.quotedAt.getTime()) ||
      card.verifiedPricing.quotedAt > card.createdAt || card.createdAt.getTime() - card.verifiedPricing.quotedAt.getTime() > 30000 ||
      moneyMinor(card.rate) !== card.verifiedPricing.rateKobo || moneyMinor(card.totalAmountInNaira) !== card.verifiedPricing.payoutKobo)) return { status: 'review' };
  const linked = observed ? ledger?.sender === 'JAMESTOWN_GIFT_CARD' && ledger.metadata?._id != null &&
    String(ledger.metadata._id) === String(card._id) && typeof card.reference === 'string' && card.reference &&
    ledger.metadata.reference === card.reference && ledger.metadata.amount === card.amount && ledger.metadata.quantity === card.quantity &&
    ledger.metadata.rate === card.rate && ledger.metadata.totalAmountInNaira === card.totalAmountInNaira
    : ledger?.metadata?.giftCardId === String(card._id);
  if (!ledger || !linked || ledger.status !== 'completed' || ledger.isGiftCard !== true || ledger.receiver !== userId ||
      ledger.metadata?.transactionType !== 'sell' ||
      ledger.isRefunded !== false || ledger.refundId != null || ledger.refundStatus === 'completed' ||
      ledger.refundAmount !== 0 || moneyMinor(ledger.amount) !== card.verifiedPricing.payoutKobo) return { status: 'review' };
  let usdCents = confirmedMinor;
  if (currency !== 'USD') {
    const quote = card.verifiedPricing, benchmark = quote.referralBenchmark;
    if (benchmark?.version !== 'usdt-sell-200-v1' || benchmark.amountUsd !== 200 || typeof benchmark.rateId !== 'string' || !benchmark.rateId || benchmark.rateId.length > 128 ||
        !(benchmark.capturedAt instanceof Date) || !(quote.quotedAt instanceof Date) || !Number.isFinite(benchmark.capturedAt.getTime()) ||
        !Number.isFinite(quote.quotedAt.getTime()) || Math.abs(benchmark.capturedAt.getTime() - quote.quotedAt.getTime()) > 30000 || benchmark.capturedAt > card.createdAt ||
        !Number.isSafeInteger(quote.rateKobo) || quote.rateKobo <= 0) return { status: 'review' };
    usdCents = referralGiftcardUsdCents({ currency, faceMinor: confirmedMinor, sourceRateKobo: quote.rateKobo,
      usdBenchmarkRateKobo: benchmark.rateKobo });
    if (usdCents == null) return { status: 'review' };
  }
  return { status: 'mapped', sale: { ...base, status: 'completed', occurredAt: completedAt.toISOString(),
    reversed: false, usdVerified: true, usdCents } };
}
module.exports = { giftcardSaleEvidence };
