const express = require("express");
const { generateShortCode } = require("../utils/shortCodeGenerator.js");
const {
  addShortenUrl,
  fetchOriginalUrl,
} = require("../controllers/urlControllers.js");
const router = express.Router();

router.post("/shorten", addShortenUrl);
router.get("/:shortCode", fetchOriginalUrl);
// router.get("/api/urls");

module.exports = router;
