import "dotenv/config"; // Must come first: the app reads env vars while loading
import mongoose from "mongoose";
import app from "./app.js";
import connectDB from "./config/db.js";
import logger from "./utils/logger.js";

// Tokens cannot be signed or checked without a secret
if (!process.env.JWT_SECRET) {
  logger.error("❌ JWT_SECRET is not set. The server cannot start without it.");
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  logger.warn("⚠️  JWT_SECRET is shorter than 32 characters. Use a longer one.");
}

// Connect to database
await connectDB();

// START SERVER
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`🌍 Environment: ${process.env.NODE_ENV || "development"}`);
});

// GRACEFUL SHUTDOWN
// Stop taking requests and let open ones finish before the database closes
const shutDown = () => {
  logger.info("⏸️  Shutting down gracefully...");
  server.close(async () => {
    logger.info("✅ Server closed");
    await mongoose.connection.close();
    logger.info("✅ Database connection closed");
    process.exit(0);
  });
};

process.on("SIGINT", shutDown);
process.on("SIGTERM", shutDown);
