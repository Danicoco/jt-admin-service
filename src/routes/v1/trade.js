const express = require("express");
const auth = require("../../middlewares/ambassadorAuth/authMiddleware");
const { TradeController } = require("../../http/controller/trades");

const { requirePermission } = require("../../middlewares/requirePermission");

const router = express.Router({ caseSensitive: true, });

router.get("/crypto", auth, TradeController.listCryptoTrans);
router.patch("/crypto/:id/complete", auth, TradeController.completeCryptoSale);
router.patch("/crypto/:id/reminders", auth, TradeController.setCryptoSaleReminders);
router.get("/referrals/withdrawals", auth, requirePermission("Trade", "canTreat"), TradeController.listReferralWithdrawals);
router.get("/referrals/withdrawals/:id/evidence", auth, requirePermission("Trade", "canTreat"), TradeController.referralWithdrawalEvidence);
router.post("/referrals/withdrawals/:id/decision", auth, requirePermission("Trade", "canTreat"), TradeController.decideReferralWithdrawal);
router.post("/gift-card/:id/face-review", auth, requirePermission("Trade", "canTreat"), TradeController.recordGiftcardFaceReview);
router.get('/referrals/slots/review', auth, requirePermission('Trade', 'canTreat'), TradeController.listReferralSlotsForReview);
router.get('/referrals/slots/:id/review', auth, requirePermission('Trade', 'canTreat'), TradeController.inspectReferralSlot);
router.post('/referrals/slots/:id/release', auth, requirePermission('Trade', 'canTreat'), TradeController.releaseReferralSlot);
router.get("/charts", auth, TradeController.chart);
router.get("/metrics", auth, TradeController.metrics);
router.get("/gift-card-requests", auth, TradeController.giftCardRequest);
router.patch("/gift-card/:id/status", auth, TradeController.processGiftCard);


module.exports = {
    baseUrl: "/admin/trade",
    router,
}
