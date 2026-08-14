const mongoose = require("mongoose");

const connectDb = async () => {
  mongoose.connection.on("connected", () => {
    console.log("DB connected");
  });
  mongoose
    .connect(process.env.MONGODB_URL)
    .then(() => console.log("Connect to MongoDB"))
    .catch((err) => {
      console.error("Error connecting to MongoDB : ", err.message);
    });
};

module.exports = connectDb;
