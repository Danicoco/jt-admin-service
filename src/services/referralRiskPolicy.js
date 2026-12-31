'use strict';
const POLICY_VERSION = 'referral-risk-v1';
const verified = u => u?.isVerified === true && (u?.isPhoneVerified === true || (u?.phoneVerifiedAt instanceof Date && Number.isFinite(u.phoneVerifiedAt.getTime()))) && u?.isActive !== false && u?.isDeleted !== true;
const blocked = u => (u?.watchlistFlag != null && u.watchlistFlag.flagged !== false) ||
  (u?.duplicateBvnFlag != null && u.duplicateBvnFlag.flagged !== false) || (u?.riskOverride != null && u.riskOverride.level !== 'low');
const email = u => typeof u?.email === 'string' ? u.email.trim().toLowerCase() : '';
const phone = u => {
  if (typeof u?.phoneNumber !== 'string') return '';
  const digits = u.phoneNumber.replace(/\D/g, '');
  return digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
};
function evaluateReferralRisk(friend, referrer) {
  const reasons = [];
  if (!friend || !referrer || !friend._id || !referrer._id || String(friend._id) === String(referrer._id)) reasons.push('invalid_accounts');
  if (!verified(friend) || !verified(referrer)) reasons.push('account_unverified');
  if (blocked(friend) || blocked(referrer)) reasons.push('account_flagged');
  const emails = [email(friend), email(referrer)], phones = [phone(friend), phone(referrer)];
  if (emails.some(v => !v) || phones.some(v => !v) || emails[0] === emails[1] || phones[0] === phones[1]) reasons.push('identity_review');
  return { status: reasons.length ? 'review' : 'clear', reasons, policyVersion: POLICY_VERSION };
}
module.exports = { evaluateReferralRisk, POLICY_VERSION };
