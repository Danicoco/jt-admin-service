'use strict';

// A catalog row comes only from the authenticated admin service. This helper
// is not wired to live sales; callers must fetch current rates and protect the
// accepted quote against changes before a sale is created or approved.
const normalized = value => typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '';
function moneyMinor(value, allowZero = false) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(minor) && (minor > 0 || (allowZero && minor === 0)) ? minor : null;
}
function selectGiftcardSaleQuote({ rows, receiptType, category, country, amount, quantity, rateId, quotedRate } = {}) {
  if (!Array.isArray(rows) || rows.length > 100000 || !normalized(receiptType) || !normalized(category) || !normalized(country)) return { status: 'invalid' };
  const amountMinor = moneyMinor(amount), submittedRateKobo = moneyMinor(quotedRate);
  const q = typeof quantity === 'number' || typeof quantity === 'string' ? Number(quantity) : NaN;
  if (!amountMinor || !submittedRateKobo || !Number.isSafeInteger(q) || q < 1 || q > 1000) return { status: 'invalid' };
  if (rateId != null && (typeof rateId !== 'string' || !rateId || rateId.length > 128)) return { status: 'invalid' };
  const matches = rows.filter(row => row && row.type === 'sell-giftcard' && row.isActive === true &&
    normalized(row.name) === normalized(receiptType) && normalized(row.category) === normalized(category) &&
    normalized(row.country) === normalized(country) &&
    (rateId == null || String(row._id) === rateId) &&
    moneyMinor(row.range?.min, true) != null && moneyMinor(row.range?.max) != null &&
    amountMinor >= moneyMinor(row.range.min, true) && amountMinor <= moneyMinor(row.range.max));
  if (matches.length !== 1) return { status: 'review', reason: 'rate_not_unique' };
  const row = matches[0], rateKobo = moneyMinor(row.rate);
  if (!rateKobo || row._id == null || !normalized(row.country)) return { status: 'review', reason: 'invalid_catalog_rate' };
  if (row.sourceCurrency != null && (typeof row.sourceCurrency !== 'string' || !/^[A-Z]{3}$/.test(row.sourceCurrency))) return { status: 'review', reason: 'invalid_catalog_currency' };
  if (rateKobo !== submittedRateKobo) return { status: 'rate_changed' };
  const product = BigInt(amountMinor) * BigInt(q) * BigInt(rateKobo);
  // Face value has two decimal places; round half a kobo up.
  const payoutKobo = (product + 50n) / 100n;
  if (payoutKobo <= 0n || payoutKobo > BigInt(Number.MAX_SAFE_INTEGER)) return { status: 'invalid' };
  return { status: 'matched', rateId: String(row._id), rateKobo, payoutKobo: Number(payoutKobo), catalogCountry: row.country,
    ...(row.sourceCurrency ? { sourceCurrency: row.sourceCurrency } : {}) };
}
module.exports = { selectGiftcardSaleQuote, moneyMinor };
