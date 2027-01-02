const OTP = require("otpauth");
exports.check = (token) =>
  process.env.CR_TOTP_SECRET
    ? new OTP.TOTP({
        secret: OTP.Secret.fromBase32(process.env.CR_TOTP_SECRET),
      }).validate({ token: String(token || ""), window: 1 }) !== null
    : true;
