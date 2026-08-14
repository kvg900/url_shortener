const mongoose = require("mongoose");
const { Schema, model } = mongoose;

const url = new Schema({
  originalUrl: {
    type: String,
    required: true,
  },
  shortenUrlKey: {
    type: String,
    required: true,
    unique: true,
  },
  createdAt: {
    type: Date,
    default: new Date(),
  },
  expiresAt: {
    type: Date,
    default: new Date(new Date().setMinutes(new Date().getMinutes() + 10)),
  },
});

const Url = model("Url", url);
module.exports = Url;
