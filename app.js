import express from "express";
import cors from "cors";
import helmet from "helmet";
import publicArticleRoutes from "./routes/publicArticleRoutes.js";
import articleRoutes from "./routes/articleRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import errorHandler from "./middleware/errorMiddleware.js";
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
      process.env.NODE_ENV === "development"
    ) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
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
app.use(express.json({ limit: "10mb" })); // Parse incoming JSON with size limit
app.use(express.urlencoded({ extended: true, limit: "10mb" })); // Parse URL-encoded data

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
