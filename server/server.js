require("dotenv").config();
const cors = require("cors");
const express = require("express");
const { redisClient } = require("./configs/redis.config.js");
const connectDb = require("./configs/db.config.js");
const router = require("./routes/urlRoutes.js");

const app = express();
app.set("trust proxy", true);
app.use(cors());
app.use(express.json());
redisClient
  .connect()
  .then(() => {
    console.log("connected to redis successfully");
  })
  .catch((error) => {
    console.log("Error : ", error);
  });

connectDb();
app.use("/api/v1", router);

app.listen(3000, () => console.log("Server listening on port 3000"));
