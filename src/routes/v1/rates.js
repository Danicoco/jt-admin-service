const express = require("express");
const { RatesController } = require("../../http/controller/rates");
const auth = require("../../middlewares/ambassadorAuth/authMiddleware");
const { requirePermission } = require('../../middlewares/requirePermission');
const { cloudConfig, uploadField } = require("../../services/cloudinaryService");

const router = express.Router();

router.post("/rates", auth, cloudConfig, uploadField("image", "rates"), RatesController.createRate);
router.patch('/rates/:id/source-currency', auth, requirePermission('Rate', 'canUpdate'), RatesController.labelGiftcardSourceCurrency);
router.get("/rates", auth, RatesController.listRates);
router.get("/platform-rate", auth, RatesController.getPlatformRate);
router.post("/platform-rate", auth, RatesController.createOrUpdatePlatformRate);
router.patch("/rates/:id", auth, cloudConfig, uploadField("image", "rates"), RatesController.updateRate);
router.delete("/rates/:id", auth, RatesController.deleteRate);

module.exports = {
  baseUrl: "/admin",
  router,
};
