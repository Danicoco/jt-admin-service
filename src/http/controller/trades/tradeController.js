const { jsonS, jsonFailed } = require("../../../utils");
const {
  listShipments,
  getShipment,
  createShipment,
  updateShipment,
  deleteShipment,
  getMetrics,
} = require("../../../services/shippingService");
const {
  fetchAddresses,
  addAddresses,
  updateAddresses,
  getCryptoTransactions,
  completeCryptoSale,
  setCryptoSaleReminders,
  getGiftCardSellRequest,
  getTradeChart,
  getTradeMetrics,
  processGiftCardSellRequest,
  getCardMetrics,
} = require("../../../services/userService");

const Controller = {
  listReferralWithdrawals: async (req, res) => {
    if (process.env.NEW_REFERRAL_V2_ENABLED !== 'true') return jsonFailed(res, {}, 'Referral withdrawals are temporarily unavailable', 503);
    try {
      const { referralWithdrawalsRuntime } = require('../../../services/referralWithdrawalsRuntime');
      const rows = await referralWithdrawalsRuntime().requests.find({ status: 'pending' },
        { projection: { userId: 1, amountKobo: 1, status: 1, createdAt: 1 } }).sort({ createdAt: 1, _id: 1 }).limit(100).toArray();
      if (rows.some(r => typeof r.userId !== 'string' || !r.userId || !Number.isSafeInteger(r.amountKobo) || r.amountKobo <= 0)) throw new Error('Withdrawal data requires reconciliation');
      return jsonS(res, 200, 'Pending referral withdrawals', rows.map(r => ({ id: String(r._id), userId: r.userId,
        amount: r.amountKobo / 100, status: r.status, createdAt: r.createdAt })));
    } catch (error) { console.error('Referral withdrawals unavailable:', error?.message); return jsonFailed(res, {}, 'Unable to load referral withdrawals', 503); }
  },
  decideReferralWithdrawal: async (req, res) => {
    if (process.env.NEW_REFERRAL_V2_ENABLED !== 'true') return jsonFailed(res, {}, 'Referral withdrawals are temporarily unavailable', 503);
    const requestId = req.params.id, reviewedBy = req.user?.id, { decision, reason = '' } = req.body || {};
    if (typeof requestId !== 'string' || !/^[a-f0-9]{64}$/.test(requestId) || typeof reviewedBy !== 'string' || !reviewedBy ||
        !['approved', 'rejected'].includes(decision) || typeof reason !== 'string' || reason.length > 500) return jsonFailed(res, {}, 'Invalid withdrawal review', 400);
    try {
      const { referralWithdrawalsRuntime } = require('../../../services/referralWithdrawalsRuntime');
      const result = await referralWithdrawalsRuntime().withdrawals.decide({ requestId, reviewedBy, decision, reason });
      if (result.status === decision) return jsonS(res, 200, 'Referral withdrawal reviewed', result);
      return jsonFailed(res, {}, result.status === 'not_found' ? 'Withdrawal request not found' : 'Withdrawal request was already reviewed', result.status === 'not_found' ? 404 : 409);
    } catch (error) { console.error('Referral withdrawal review failed:', error?.message); return jsonFailed(res, {}, 'Unable to review referral withdrawal', 503); }
  },
  listCryptoTrans: async (req, res) => {
    const { giftcard, cryptoType, coin, transactionType, completion, page = 1 } = req.query;
    try {
      const trans = await getCryptoTransactions(cryptoType, coin, giftcard, transactionType, page, 20, completion);
      return jsonS(res, 200, "Crypto Transaction fetched", trans);
    } catch (err) {
      console.error("Error fetching crypto transaction:", err);
      return jsonFailed(res, {}, "Cannot fetch crypto transaction", 500);
    }
  },
  completeCryptoSale: async (req, res) => {
    const { id } = req.params;
    const { finalAmount, note } = req.body || {};
    try {
      const trans = await completeCryptoSale(id, {
        finalAmount,
        note,
        admin: { id: req.user?.id, email: req.user?.email },
      });
      return jsonS(res, 200, "Crypto sale marked as completed", trans);
    } catch (err) {
      const status = err?.response?.status;
      const message = err?.response?.data?.message;
      if (status && status < 500 && message) return jsonFailed(res, {}, message, status);
      console.error("Error completing crypto sale:", err?.response?.data || err.message);
      return jsonFailed(res, {}, "Cannot mark crypto sale as completed", 500);
    }
  },
  setCryptoSaleReminders: async (req, res) => {
    const { id } = req.params;
    const { muted } = req.body || {};
    try {
      const trans = await setCryptoSaleReminders(id, {
        muted,
        admin: { id: req.user?.id, email: req.user?.email },
      });
      return jsonS(res, 200, muted ? "Reminders turned off for this sale" : "Reminders turned on for this sale", trans);
    } catch (err) {
      const status = err?.response?.status;
      const message = err?.response?.data?.message;
      if (status && status < 500 && message) return jsonFailed(res, {}, message, status);
      console.error("Error updating crypto sale reminders:", err?.response?.data || err.message);
      return jsonFailed(res, {}, "Cannot update reminders for this sale", 500);
    }
  },
  metrics: async (req, res) => {
    try {
      const trans = await Promise.all([
        getTradeMetrics(),
        getCardMetrics()
      ])
      return jsonS(res, 200, "Crypto Transaction fetched", trans);
    } catch (err) {
      console.error("Error fetching crypto transaction:", err);
      return jsonFailed(res, {}, "Cannot fetch crypto transaction", 500);
    }
  },
  chart: async (req, res) => {
    try {
      const trans = await getTradeChart();
      return jsonS(res, 200, "Crypto Transaction fetched", trans);
    } catch (err) {
      console.error("Error fetching crypto transaction:", err);
      return jsonFailed(res, {}, "Cannot fetch crypto transaction", 500);
    }
  },
  giftCardRequest: async (req, res) => {
    const { status } = req.query;
    try {
      const trans = await getGiftCardSellRequest(status);
      return jsonS(res, 200, "Gift card request fetched", trans);
    } catch (err) {
      console.error("Error fetching crypto transaction:", err);
      return jsonFailed(res, {}, "Cannot fetch crypto transaction", 500);
    }
  },
  processGiftCard: async (req, res) => {
    const { id } = req.params;
    const { status, reason } = req.body;
    try {
      console.log({ id, status, reason });
      const trans = await processGiftCardSellRequest(id, { status, reason });
      console.log(trans);
      return jsonS(res, 200, "Gift card request fetched", trans);
    } catch (err) {
      console.error("Error fetching crypto transaction:", err);
      return jsonFailed(res, {}, "Cannot fetch crypto transaction", 500);
    }
  },
};

module.exports = Controller;
