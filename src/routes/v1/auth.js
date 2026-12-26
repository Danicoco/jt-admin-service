const express = require("express");
const { AuthController } = require("../../http/controller/auth");
const auth = require("../../middlewares/ambassadorAuth/authMiddleware");
const { requirePermission } = require("../../middlewares/requirePermission");

const router = express.Router();

router.post("/signup", auth, requirePermission("Admin", "canCreate"), AuthController.signUp);
router.post("/login", AuthController.login);
router.post("/verify/phone", AuthController.verifyPhoneNumber);
router.post("/resend-otp", AuthController.resendVerificationOtp);

module.exports = {
    baseUrl: "/admin",
    router,
};