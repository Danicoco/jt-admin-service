'use strict';
const { createHash, randomUUID } = require('node:crypto');
const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Staff must independently review the complete history. Never release a slot
// with a qualifying or unresolved sale. The attribution is preserved.
function createReferralSlotReviewMongo({ client, slots, audits, collections, evaluate, now = () => new Date() }) {
  if (!client || !slots || !audits || !collections || typeof evaluate !== 'function' || typeof now !== 'function') throw new TypeError('Slot review storage required');
  return async function release({ referrerId, friendId, slotNumber, reviewedBy, note, reviewedHistory }) {
    if (![referrerId, friendId, reviewedBy].every(x => typeof x === 'string' && x.length > 0 && x.length <= 128) ||
        referrerId === friendId || !Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 5 ||
        typeof note !== 'string' || note.trim().length < 15 || note.length > 500 || reviewedHistory !== true) throw new TypeError('Invalid slot review');
    const slotId = digest('bread-v1', referrerId, slotNumber), session = client.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        const slot = await slots.findOne({ _id: slotId, referrerId, friendId, slotNumber, status: 'pending' }, { session });
        if (!slot) { result = { status: 'unavailable' }; return; }
        const at = now();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime()) || !(slot.signupAt instanceof Date) ||
            !(slot.deadline instanceof Date) || slot.deadline.getTime() !== slot.signupAt.getTime() + 30 * 86400000) throw new Error('Invalid referral deadline');
        if (at < slot.deadline) { result = { status: 'not_due' }; return; }
        const evidence = await evaluate({ referrerId, friendId, slot: slotNumber, asOf: at, session });
        if (evidence?.status !== 'review' || !Array.isArray(evidence.reasons) || evidence.reasons.length !== 1 ||
            evidence.reasons[0] !== 'incomplete_trade_evidence' || !Array.isArray(evidence._guards) || evidence._guards.length === 0 ||
            !Number.isSafeInteger(evidence.totalUsdCents) || evidence.totalUsdCents < 0 || evidence.totalUsdCents >= 20000 ||
            evidence._guards.length > 1000 || !(evidence.signedUpAt instanceof Date) || evidence.signedUpAt.getTime() !== slot.signupAt.getTime() ||
            !(evidence.invitedAt instanceof Date) || !(slot.invitedAt instanceof Date) || evidence.invitedAt.getTime() !== slot.invitedAt.getTime()) {
          result = { status: 'review' }; return;
        }
        const seen = new Set();
        for (const [name, id] of evidence._guards) {
          if (!Object.hasOwn(collections, name) || id == null) throw new Error('Invalid evidence guard');
          const key = `${name}:${String(id)}`; if (seen.has(key)) continue; seen.add(key);
          const guarded = await collections[name].updateOne({ _id: id }, { $inc: { referralSlotReviewGuard: 1 } }, { session });
          if (guarded.modifiedCount !== 1) throw new Error('Evidence changed concurrently');
        }
        const changed = await slots.updateOne({ _id: slotId, referrerId, friendId, status: 'pending', deadline: slot.deadline },
          { $set: { status: 'expired', expiredAt: at } }, { session });
        if (changed.modifiedCount !== 1) throw new Error('Slot changed concurrently');
        await audits.insertOne({ _id: randomUUID(), type: 'referral_slot_release', slotId, referrerId, friendId, slotNumber,
          reviewedBy, note: note.trim(), reviewedAt: at, observedUsdCents: evidence.totalUsdCents }, { session });
        result = { status: 'expired' };
      });
      return result;
    } finally { await session.endSession(); }
  };
}
module.exports = { createReferralSlotReviewMongo };
