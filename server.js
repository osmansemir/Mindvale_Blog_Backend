import "dotenv/config"; // Must come first: the app reads env vars while loading
import mongoose from "mongoose";
import app from "./app.js";
import connectDB from "./config/db.js";
import logger from "./utils/logger.js";

// Connect to database
await connectDB();

// START SERVER
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`🌍 Environment: ${process.env.NODE_ENV || "development"}`);
});

// GRACEFUL SHUTDOWN
process.on("SIGINT", async () => {
  logger.info("\n⏸️  Shutting down gracefully...");
  await mongoose.connection.close();
  logger.info("✅ Database connection closed");
  server.close(() => {
    logger.info("✅ Server closed");
    process.exit(0);
  });
});

// Handle other shutdown signals
process.on("SIGTERM", async () => {
  logger.info("\n⏸️  Shutting down gracefully...");
  await mongoose.connection.close();
  server.close(() => {
    logger.info("✅ Server closed");
    process.exit(0);
  });
});
