import express from "express";
import {
  getArticles,
  getArticleById,
  getArticle,
  getUserArticles,
  getSlugs,
  getTags,
} from "../controllers/articleController.js";
import { optionalAuth } from "../middleware/authMiddleware.js";
import { validateParams, validateQuery } from "../middleware/validateRequest.js";
import {
  articleIdSchema,
  articleListQuerySchema,
  articleSlugSchema,
} from "../validators/articleValidators.js";
import { publicReadLimiter } from "../middleware/rateLimiter.js";

const router = express.Router();

// Everything visitors read. The limiter is added to each route, so requests
// that match none of them only count towards the general limit.
// A token is optional, and shows authors and admins more
router.get(
  "/",
  publicReadLimiter,
  optionalAuth,
  validateQuery(articleListQuerySchema),
  getArticles,
); // GET all approved (or filter by status if admin)
router.get("/slugs", publicReadLimiter, getSlugs); // GET all slugs
router.get("/tags", publicReadLimiter, getTags); // GET all tags
router.get(
  "/user/:id",
  publicReadLimiter,
  optionalAuth,
  validateParams(articleIdSchema),
  getUserArticles,
); // GET all articles of one user
router.get(
  "/by-id/:id",
  publicReadLimiter,
  optionalAuth,
  validateParams(articleIdSchema),
  getArticleById,
); // GET one by Id
router.get(
  "/:slug",
  publicReadLimiter,
  optionalAuth,
  validateParams(articleSlugSchema),
  getArticle,
); // GET one by slug

export default router;
