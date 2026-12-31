'use strict';

// Program-specific USD equivalent using the verified gift-card rate and the
// configured USDT sell benchmark. This is not a market exchange rate.
function referralGiftcardUsdCents({ currency, faceMinor, sourceRateKobo, usdBenchmarkRateKobo }) {
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) || !Number.isSafeInteger(faceMinor) || faceMinor <= 0) return null;
  if (currency === 'USD') return faceMinor;
  if (!Number.isSafeInteger(sourceRateKobo) || sourceRateKobo <= 0 ||
      !Number.isSafeInteger(usdBenchmarkRateKobo) || usdBenchmarkRateKobo <= 0) return null;
  const numerator = BigInt(faceMinor) * BigInt(sourceRateKobo), denominator = BigInt(usdBenchmarkRateKobo);
  const result = (numerator + denominator / 2n) / denominator;
  return result > 0n && result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : null;
}
function selectHighestUsdGiftcardBenchmark(rows) {
  if (!Array.isArray(rows) || rows.length > 100000) return { status: 'review' };
  const { moneyMinor } = require('./giftcardSaleQuote');
  const active = rows.filter(row => row?.type === 'sell-giftcard' && row?.isActive === true);
  // Without complete currency labels, the actual highest USD quote is unknown.
  if (!active.length || active.some(row => typeof row.sourceCurrency !== 'string' || !/^[A-Z]{3}$/.test(row.sourceCurrency))) return { status: 'review' };
  const usd = active.filter(row => row.sourceCurrency === 'USD');
  if (!usd.length || usd.some(row => row._id == null || moneyMinor(row.rate) == null)) return { status: 'review' };
  const sorted = usd.map(row => ({ rateId: String(row._id), rateKobo: moneyMinor(row.rate) }))
    .sort((a, b) => b.rateKobo - a.rateKobo || a.rateId.localeCompare(b.rateId));
  return { status: 'matched', ...sorted[0] };
}

// The authenticated rate source must supply the full active USDT sell-rate
// list. Ambiguous overlapping ranges or stale timestamps must stay in review.
function selectUsdtSellBenchmark({ rows, capturedAt, quotedAt }) {
  const { moneyMinor } = require('./giftcardSaleQuote');
  if (!Array.isArray(rows) || rows.length > 10000 || !(capturedAt instanceof Date) || !(quotedAt instanceof Date) ||
      !Number.isFinite(capturedAt.getTime()) || !Number.isFinite(quotedAt.getTime()) ||
      Math.abs(capturedAt.getTime() - quotedAt.getTime()) > 30000) return { status: 'review' };
  const matches = rows.filter(row => row?.type === 'sell-crypto' && row.isActive === true &&
    typeof row.name === 'string' && row.name.toLowerCase() === 'usdt' &&
    moneyMinor(row.range?.min, true) != null && moneyMinor(row.range?.max) != null &&
    moneyMinor(row.range.min, true) <= 20000 && moneyMinor(row.range.max) >= 20000);
  if (matches.length !== 1) return { status: 'review' };
  const rate = matches[0], rateKobo = moneyMinor(rate.rate);
  if (rate._id == null || !rateKobo || !(rate.updatedAt instanceof Date) ||
      !Number.isFinite(rate.updatedAt.getTime()) || rate.updatedAt > capturedAt) return { status: 'review' };
  return { status: 'matched', version: 'usdt-sell-200-v1', rateId: String(rate._id), rateKobo, amountUsd: 200, capturedAt };
}
module.exports = { referralGiftcardUsdCents, selectHighestUsdGiftcardBenchmark, selectUsdtSellBenchmark };
