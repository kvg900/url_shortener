const redis = require("redis");

const redisClient = redis.createClient({
  socket: {
    host: process.env.REDIS_HOST || "127.0.0.1",
    port: process.env.REDIS_LOCAL_PORT || 6379,
  },
});

redisClient.on("error", (err) => console.log("Redis client Error", err));

// module.exports = { redisClient };
exports.redisClient = redisClient;
