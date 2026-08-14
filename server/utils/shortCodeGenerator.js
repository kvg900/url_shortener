const { randomBytes } = require("crypto");

const alphabet =
  "0123456789qwertyuiopasdfghjklzxcvbnmQWERTYUIOPASDFGHJKLZXCVBNM";

const generateShortCode = (length = 7) => {
  const bytes = randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i++) {
    code += alphabet[bytes[i] % bytes.length];
  }

  return code;
};
// module.exports = { generateShortCode };
exports.generateShortCode = generateShortCode;
