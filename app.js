import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import publicArticleRoutes from "./routes/publicArticleRoutes.js";
import articleRoutes from "./routes/articleRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import errorHandler from "./middleware/errorMiddleware.js";
import logger from "./utils/logger.js";
import { apiLimiter } from "./middleware/rateLimiter.js";
import {
  morganMiddleware,
  captureResponseBody,
} from "./middleware/morganMiddleware.js";

const app = express();

// Security Headers - Apply helmet early in the middleware chain
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
      },
    },
    crossOriginEmbedderPolicy: false, // Disable if causing CORS issues
  }),
);

// Development servers of the frontend run on this computer, on any port
const isLocalOrigin = (origin) =>
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

/**
 * Whether an origin matches ALLOWED_ORIGIN_PATTERN, such as the preview
 * deployments of the frontend, whose addresses change with every deploy.
 * The pattern must match the whole origin. Unset, or invalid, matches nothing.
 */
const matchesOriginPattern = (origin) => {
  const pattern = process.env.ALLOWED_ORIGIN_PATTERN?.trim();
  if (!pattern) return false;
  try {
    return new RegExp(`^(?:${pattern})$`).test(origin);
  } catch {
    logger.warn("⚠️  ALLOWED_ORIGIN_PATTERN is not a valid pattern, so it is ignored");
    return false;
  }
};

// CORS Configuration
const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps or Postman)
    if (!origin) return callback(null, true);

    // Parse allowed origins from environment variable
    const allowedOrigins = process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim())
      : ["http://localhost:3000", "http://localhost:5173"]; // Default for development

    if (
      allowedOrigins.includes(origin) ||
      matchesOriginPattern(origin) ||
      (process.env.NODE_ENV === "development" && isLocalOrigin(origin))
    ) {
      callback(null, true);
    } else {
      // No CORS headers: the browser refuses the response. This is not a
      // server error, so it is neither logged nor answered with a 500.
      callback(null, false);
    }
  },
  credentials: true, // Allow cookies to be sent
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));

// Morgan Logging
app.use(captureResponseBody);
if (process.env.NODE_ENV === "development") app.use(morganMiddleware);

// Body parser
// The largest valid request is an article of 100,000 characters
app.use(express.json({ limit: "512kb" })); // Parse incoming JSON with size limit
app.use(express.urlencoded({ extended: true, limit: "512kb" })); // Parse URL-encoded data

// Health check for the host, outside every rate limit
app.get("/api/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res
    .status(connected ? 200 : 503)
    .json({ status: connected ? "ok" : "unavailable" });
});

// Public reading has its own rate limit, so it is mounted before the general one
app.use("/api/articles", publicArticleRoutes);

// General API rate limiting (applies to all other routes)
app.use("/api/", apiLimiter);

// Mount the routes
app.use("/api/articles", articleRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);

// 404 Handler - Catch all undefined routes
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    statusCode: 404,
    message: `Route ${req.method} ${req.originalUrl} not found`,
  });
});

// Error Middleware
app.use(errorHandler);

export default app;
