import { ipKeyGenerator, rateLimit } from "express-rate-limit";

/**
 * Identify clients by their own IP instead of the proxy's.
 * Render serves all traffic through Cloudflare, which sets CF-Connecting-IP.
 * Elsewhere clients could forge that header, so it is only trusted on Render.
 */
export const getClientKey = (req) => {
  const clientIp = process.env.RENDER && req.get("cf-connecting-ip");
  return ipKeyGenerator(clientIp || req.ip);
};

/**
 * Rate limiter for authentication endpoints
 * Prevents brute-force attacks on login/register
 */
export const authLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 requests per windowMs
  message: {
    success: false,
    statusCode: 429,
    message:
      "Too many authentication attempts. Please try again after 15 minutes.",
  },
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers
  // Skip rate limiting in test environment
  skip: (req) => process.env.NODE_ENV === "test",
});

/**
 * Rate limiter for article creation
 * Prevents spam article creation
 */
export const createArticleLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // Limit each IP to 10 article creations per hour
  message: {
    success: false,
    statusCode: 429,
    message: "Too many articles created. Please try again after an hour.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === "test",
});

/**
 * Rate limiter for reading public content
 * Higher, because the server of the website reads for all its visitors
 */
export const publicReadLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // Limit each IP to 1,000 requests per 15 minutes
  message: {
    success: false,
    statusCode: 429,
    message: "Too many requests. Please try again after 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === "test",
});

/**
 * General API rate limiter
 * Prevents API abuse
 */
export const apiLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per 15 minutes
  message: {
    success: false,
    statusCode: 429,
    message: "Too many requests. Please try again after 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === "test",
});

/**
 * Strict rate limiter for sensitive operations
 * Used for role changes, account deletion, etc.
 */
export const strictLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Limit each IP to 3 requests per hour
  message: {
    success: false,
    statusCode: 429,
    message: "Too many requests for this operation. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === "test",
});
