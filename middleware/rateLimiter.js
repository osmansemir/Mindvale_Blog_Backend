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

/** Identify signed-in people by their account, wherever they connect from */
const getUserKey = (req) => `user:${req.user._id}`;

/**
 * Rate limiter for logging in
 * Prevents brute-force attacks. Only failed attempts count, so people who
 * share a network don't lock each other out by logging in.
 */
export const loginLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 failed logins per windowMs
  skipSuccessfulRequests: true,
  message: {
    success: false,
    statusCode: 429,
    message: "Too many failed logins. Please try again after 15 minutes.",
  },
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers
  // Skip rate limiting in test environment
  skip: (req) => process.env.NODE_ENV === "test",
});

/**
 * Rate limiter for registering
 * Prevents mass sign-ups from one address
 */
export const registerLimiter = rateLimit({
  keyGenerator: getClientKey,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 registrations per windowMs
  message: {
    success: false,
    statusCode: 429,
    message: "Too many registrations. Please try again after 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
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
 * Rate limiter for upgrading your own account to author
 * Counted per account, so others on the same network are not affected
 */
export const upgradeLimiter = rateLimit({
  keyGenerator: getUserKey,
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Limit each account to 3 requests per hour
  message: {
    success: false,
    statusCode: 429,
    message: "Too many requests for this operation. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === "test",
});

/**
 * Rate limiter for admins changing roles and deleting users
 * Counted per admin, and high enough to clean up after a wave of spam
 */
export const userAdminLimiter = rateLimit({
  keyGenerator: getUserKey,
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // Limit each admin to 50 changes per hour
  message: {
    success: false,
    statusCode: 429,
    message: "Too many requests for this operation. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === "test",
});
