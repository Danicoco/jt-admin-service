'use strict';

// Candidate mapper for records read directly from the authoritative database.
// It does not assert completeness, fraud clearance or guard concurrent changes.
// Unknown/legacy data must be reviewed rather than guessed.
function units8(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100000000) return null;
  const fixed = value.toFixed(8);
  if (Math.abs(Number(fixed) - value) > 1e-10) return null;
  const [whole, fraction] = fixed.split('.');
  return BigInt(whole) * 100000000n + BigInt(fraction);
}
function cryptoSaleEvidence(record, userId) {
  if (!record || typeof userId !== 'string' || !userId || String(record.sender) !== userId ||
      record.type !== 'CRYPTO' || record.crytoType !== 'sell' || record.isGiftCard === true ||
      !['btc', 'usdt', 'usdc'].includes(record.coin) || record._id == null ||
      !(record.createdAt instanceof Date) || !Number.isFinite(record.createdAt.getTime())) return { status: 'review' };
  const base = { id: `crypto:${String(record._id)}`, userId, kind: 'crypto_sale', status: record.status,
    occurredAt: record.createdAt.toISOString() };
  if (['pending', 'processing', 'held'].includes(record.status)) return { status: 'mapped', sale: base };
  if (['failed', 'refunded'].includes(record.status) || record.isRefunded === true) return { status: 'mapped', sale: { ...base, reversed: true } };
  if (record.status !== 'completed' || record.isRefunded !== false || record.refundId != null ||
      record.refundStatus === 'completed' || typeof record.refundAmount !== 'number' || record.refundAmount !== 0) return { status: 'review' };
  const qty = units8(record.metadata?.coinQty);
  if (qty == null) return { status: 'review' };
  let cents;
  if (record.coin === 'btc') {
    const price = units8(record.metadata?.priceUsd);
    if (price == null) return { status: 'review' };
    // BTC sales use coin quantity multiplied by the captured USD price.
    cents = (qty * price + 50000000000000n) / 100000000000000n;
  } else {
    // The existing USDT/USDC sale path records the stablecoin quantity as
    // its USD amount. Mirror that server calculation; do not alter payment.
    cents = (qty + 500000n) / 1000000n;
  }
  if (cents <= 0n || cents > BigInt(Number.MAX_SAFE_INTEGER)) return { status: 'review' };
  const recorded = record.metadata?.usdSold;
  if (typeof recorded !== 'number' || !Number.isFinite(recorded) || Math.abs(recorded * 100 - Number(cents)) > 0.01) return { status: 'review' };
  return { status: 'mapped', sale: { ...base, reversed: false, usdVerified: true, usdCents: Number(cents) } };
}
module.exports = { cryptoSaleEvidence };
