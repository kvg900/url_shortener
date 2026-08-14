const Url = require("../models/url.model.js");
const { generateShortCode } = require("../utils/shortCodeGenerator.js");
const { redisClient } = require("../configs/redis.config.js");
const { validUrl } = require("../utils/validator.js");

const addShortenUrl = async (req, res) => {
  const { originalUrl } = req.body;

  if (
    !originalUrl ||
    typeof originalUrl !== "string" ||
    !validUrl(originalUrl)
  ) {
    return res.status(400).json({ error: "originalUrl is required" });
  }

  let attempts = 3;
  while (attempts > 0) {
    attempts--;
    const code = generateShortCode();
    try {
      const savedUrl = await Url.create({
        originalUrl,
        shortenUrlKey: code,
      });

      return res.status(201).json({
        shortenUrlKey: savedUrl.shortenUrlKey,
        shortUrl: `${req.protocol}://${req.get("host")}/api/v1/${savedUrl.shortenUrlKey}`,
      });
    } catch (error) {
      // 11000 = Mongo duplicate key error. Only this specific error is worth retrying.
      if (error.code === 11000) {
        continue; // collision on shortCode, try a new random code
      }
      console.error("Error saving shortened url:", error);
      // alert(error);
      return res.status(500).json({ problem: error });
    }
  }

  return res
    .status(500)
    .json({ error: "Could not generate a unique short code, please retry" });
};

const fetchOriginalUrl = async (req, res) => {
  const { shortCode } = req.params;

  try {
    const cached = await redisClient.get(`url:${shortCode}`);
    if (cached) {
      // return res.status(200).json({ originalUrl: cached, cached: true });
      return res.redirect(301, cached);
    }

    const lockKey = `lock:${shortCode}`;
    const aquired = await redisClient.set(lockKey, "1", "NX", "PX", 2000);

    if (aquired) {
      try {
        const urlInstance = await Url.findOne({ shortenUrlKey: shortCode });

        if (!urlInstance) {
          return res.status(404).json({ error: "Short URL not found" });
        }

        await redisClient.set(
          `url:${shortCode}`,
          urlInstance.originalUrl,
          "EX",
          3600,
        );

        // return res
        //   .status(200)
        //   .json({ originalUrl: urlInstance.originalUrl, cached: false });
        return res.redirect(301, urlInstance.originalUrl);
      } finally {
        await redisClient.del(lockKey);
      }
    } else {
      await new Promise((r) => setTimeout(r, 50));
      const cached = await redisClient.get(`url:${shortCode}`);
      if (cached) return cached;
      return await Url.findOne({ shortCode }).then(
        (d) => d?.originalUrl ?? null,
      );
    }
  } catch (error) {
    console.error("Error fetching original url:", error);
    return res.status(500).json({ error: "Failed to fetch url" });
  }
};

// module.exports = {
//   addShortenUrl,
//   fetchOriginalUrl,
// };

exports.addShortenUrl = addShortenUrl;
exports.fetchOriginalUrl = fetchOriginalUrl;
