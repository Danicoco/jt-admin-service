'use strict';

const { evaluateReferralRisk } = require('./referralRiskPolicy');
const terms = require('./newReferralTerms');

// Read-only calculation for server-loaded evidence. The result is provisional:
// it neither creates rewards nor authorizes a wallet credit. Ambiguous records
// remain for staff review instead of being treated as confirmed sales.
function provisionalReferralQualification({ friend, referrer, signedUpAt, asOf, sales, evidenceComplete = false } = {}) {
  if (!(signedUpAt instanceof Date) || !Number.isFinite(signedUpAt.getTime()) ||
      !(asOf instanceof Date) || !Number.isFinite(asOf.getTime()) || asOf < signedUpAt ||
      !Array.isArray(sales) || sales.length > 1000) throw new TypeError('Invalid referral evidence');
  const risk = evaluateReferralRisk(friend, referrer);
  if (risk.status !== 'clear') return { status: 'review', reasons: risk.reasons, totalUsdCents: 0 };
  const deadline = signedUpAt.getTime() + terms.windowDays * 86400000;
  const seen = new Set(), included = [];
  let total = 0, unclear = false;
  for (const sale of sales) {
    if (!sale || !['crypto_sale', 'giftcard_sale'].includes(sale.kind)) continue;
    if (typeof sale.userId !== 'string' || sale.userId !== String(friend._id) ||
        typeof sale.id !== 'string' || !sale.id || sale.id.length > 160 || seen.has(sale.id)) {
      return { status: 'review', reasons: ['duplicate_or_invalid_sale'], totalUsdCents: 0 };
    }
    seen.add(sale.id);
    const when = sale.occurredAt instanceof Date ? sale.occurredAt.getTime() : NaN;
    if (!Number.isFinite(when)) { unclear = true; continue; }
    if (when < signedUpAt.getTime() || when >= deadline || when > asOf.getTime()) continue;
    if (['pending', 'processing', 'held'].includes(sale.status)) { unclear = true; continue; }
    if (sale.reversed === true || ['failed', 'refunded', 'declined'].includes(sale.status)) continue;
    if (sale.status !== 'completed' || sale.reversed !== false || sale.valueKnown !== true ||
        !Number.isSafeInteger(sale.usdCents) || sale.usdCents <= 0 || !Number.isSafeInteger(total + sale.usdCents)) {
      unclear = true; continue;
    }
    total += sale.usdCents;
    included.push({ id: sale.id, kind: sale.kind, usdCents: sale.usdCents, occurredAt: sale.occurredAt });
  }
  if (unclear) return { status: 'review', reasons: ['unclear_trade_evidence'], totalUsdCents: total };
  if (total >= terms.thresholdCents) return { status: 'provisional', totalUsdCents: total, sales: included, manualReviewRequired: true };
  // A missing record can never prove that a friend failed to qualify. Releasing
  // the slot automatically requires independent proof of complete evidence.
  if (asOf.getTime() >= deadline && evidenceComplete !== true) {
    return { status: 'review', reasons: ['incomplete_trade_evidence'], totalUsdCents: total, sales: included };
  }
  return { status: asOf.getTime() >= deadline ? 'expired' : 'pending', totalUsdCents: total };
}

module.exports = { provisionalReferralQualification };
