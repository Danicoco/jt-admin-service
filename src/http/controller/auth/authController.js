const { jsonS, jsonFailed } = require("../../../utils");
var jwt = require("jsonwebtoken");
var config = require("../../../config/jwt");
const Admin = require("../../../models/admin");
const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const errorHandler = require("../../../utils/errorHandler");
const { getOtp, verifyOtp, verifyOtpTemp } = require("../../../helpers/twilio");
const { sendEmailNotification } = require("../../../services/emailNotification");
const Role = require("../../../models/role");
const { checkWithLimit } = require("../../../utils/attemptLimit");
const { loginAlertTemplate, loginContext } = require("../../../utils/emails/loginAlert");


const Controller = {
    signUp: async (req, res) => {
        const { firstName, lastName, email, phoneNumber, password, role, roleId } = req.body;

        if(!firstName || !lastName || !email || !password || !phoneNumber ||!role || !roleId) {
          return jsonFailed(res, {}, "firstName, lastName, email, password, role and valid phone number required", 400)
        }

        try {
            const userExists = await Admin.findOne({ email: { $regex: new RegExp("^" + email.toLowerCase(), "i") } });
            if(userExists){
                return jsonFailed(res, {}, "An account already exists with this email", 400);
            }
            const numberExists = await Admin.findOne({ phoneNumber: phoneNumber });
            if (numberExists){
                return jsonFailed(res, {}, "An account already exist with this phone number", 400);
            }
            const dbRole = await Role.findOne({ _id: roleId });
            if (!dbRole) return jsonFailed(res, {}, "Role not found", 400);

            const hashedPassword = bcrypt.hashSync(password, 8);
            await Admin.create({ _id: uuidv4(), firstName, lastName, email:  email.toLowerCase(), password: hashedPassword, phoneNumber, role, roleId, mustChangePassword: true });
            await Role.updateOne({ _id: dbRole._id }, { numberOfUserAssigned: Number(dbRole.numberOfUserAssigned || 0) + 1 });
            //getOtp(phoneNumber);
            // const authToken = Controller.getToken(user);
            return jsonS(res, 200, "success", {}, {});
        } catch (error) {
            console.error(error);
            errorHandler(error, req, res)
            return jsonFailed(res, {}, "server error", 500);
        }
    },

    login: async (req, res) => {
      const { email, password } = req.body;
      try {
        const adminExist = await Admin.findOne({ email: String(email || "").toLowerCase().trim() }).lean()
        // Handle case when admin does not exist
        if (!adminExist) {
            return jsonFailed(res, null, "Admin not found", 404);
        }

        // check the password first, so account status isn't revealed to
        // someone who only knows the email
        const passwordCheck = await checkWithLimit(Admin, adminExist._id, "password", () =>
          bcrypt.compare(String(password || ""), adminExist.password),
        );
        if (passwordCheck.locked) return jsonFailed(res, null, passwordCheck.message, 429);
        if (!passwordCheck.ok) {
          return jsonFailed(res, null, "Invalid username or password");
        }

        // inactive (or unverified) admins can't log in
        if (adminExist.isActive !== true) {
          return jsonFailed(res, null, "Your admin account is inactive. Contact an administrator.", 403);
        }
        if (adminExist.isVerified !== true) {
          return jsonFailed(res, null, "Admin not verified", 403);
        }

        const role = await Role.findOne({ _id: adminExist.roleId });
        req.session.admin = adminExist;
        var token = Controller.getToken(adminExist, role);

        // fire-and-forget: a mail failure must never block the login
        sendEmailNotification(
          adminExist.email,
          "New sign-in to your Jamestown admin account",
          loginAlertTemplate(adminExist.firstName, loginContext(req)),
        ).catch((e) => console.error("admin login alert email error:", e.message));

        return jsonS(res, 200, "success", token, {});
        
      } catch (error) {
        console.error(error);
        errorHandler(error, req, res);
        return jsonFailed(res, {}, "server error", 500);
      }
    },

    verifyPhoneNumber: async (req, res) => {
        const { phoneNumber, otp } = req.body;
    
        try {
        if (!otp) return jsonFailed(res, null, "OTP cannot be empty", 400);
        if (!phoneNumber) return jsonFailed(res, null, "Phone number cannot be empty", 400);
    
        const user = await Admin.findOne({ phoneNumber: phoneNumber });
        if (!user) {
            return jsonFailed(res, null, "User not found", 404);
        }
    
        if (user.isVerified === true) {
            return jsonFailed(res, null, "User already verified", 400);
        }
        // verifying a phone must not reactivate a deactivated admin
        if (user.isActive === false) {
            return jsonFailed(res, null, "Your admin account is inactive. Contact an administrator.", 403);
        }
    
        const verification = await verifyOtpTemp(phoneNumber, otp);
        if (verification.status === "approved") {
    
            const updateResult = await Admin.updateOne(
            { phoneNumber: phoneNumber, isVerified: false }, 
            { $set: { isVerified: true } }
            );
    
            if (updateResult.nModified === 0) {
            console.error('Failed to update user verification status');
            return jsonFailed(res, {}, "Failed to update user verification status", 500);
            }
    
            const acctData = {
            email: user.email,
            name: user.name,
            phoneNumber: user.phoneNumber,
            role: user.role
            };
    
            req.session.user = user;
            const authToken = Controller.getToken(user);
            return jsonS(res, 200, "success", authToken, { acctData });
        }
    
        return jsonFailed(res, null, "Invalid 6-digit code");
    
        } catch (error) {
        console.error("Error verifying phone number:", error);
        return jsonFailed(res, {}, "Internal Server Error", 500);
        }
    },

    getToken: (admin,role) => {
        const token = jwt.sign(
        {
            id: admin._id,
            email: admin.email,
            role: admin.role,          
            is_user: true
        },
        config.jwt_secret,
        {
            expiresIn: config.admin_token_ttl_seconds,
        }
        );
    
        return {
        email: admin.email,
        is_user: true,
        role: admin.role,             
        token: token,
        token_type: "jwt",
        permissions: role?.permissions,
        mustChangePassword: admin.mustChangePassword !== false,
        expiresIn: config.admin_token_ttl_seconds,
        };
    },

    resendVerificationOtp: async (req, res) => {
        try {
            const { phoneNumber } = req.body;
            getOtp(phoneNumber);
            return jsonS(res, 200, "success", {}, {});
        } catch (error){
            console.error("There was a problem resending otp:", error);
            return jsonFailed(res, null, "Unable to verify phone number");
        }
    },

  
};
module.exports = Controller;