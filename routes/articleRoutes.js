import express from "express";
import {
  createArticle,
  updateArticle,
  deleteArticle,
  getMyArticles,
  submitForReview,
  getPendingArticles,
  approveArticle,
  rejectArticle,
  withdrawChanges,
} from "../controllers/articleController.js";
import {
  protect,
  authorizeRoles,
  authorizeOwnership,
} from "../middleware/authMiddleware.js";
import {
  validate,
  validateParams,
  validateQuery,
} from "../middleware/validateRequest.js";
import {
  createArticleSchema,
  updateArticleSchema,
  articleIdSchema,
  approveArticleSchema,
  rejectArticleSchema,
  articleListQuerySchema,
} from "../validators/articleValidators.js";
import { createArticleLimiter } from "../middleware/rateLimiter.js";

const router = express.Router();

router.post(
  "/",
  protect,
  authorizeRoles("admin", "author"),
  createArticleLimiter, // Prevent spam article creation
  validate(createArticleSchema),
  createArticle,
); // POST create
router.put(
  "/:id",
  protect,
  authorizeRoles("admin", "author"),
  validateParams(articleIdSchema),
  validate(updateArticleSchema),
  authorizeOwnership,
  updateArticle,
); // PUT update
router.delete(
  "/:id",
  protect,
  authorizeRoles("admin", "author"),
  validateParams(articleIdSchema),
  authorizeOwnership,
  deleteArticle,
); // DELETE one

// Draft workflow routes
router.get(
  "/my/articles",
  protect,
  validateQuery(articleListQuerySchema),
  getMyArticles,
); // GET author's own articles (all statuses)
router.post(
  "/:id/submit",
  protect,
  authorizeRoles("admin", "author"),
  validateParams(articleIdSchema),
  submitForReview,
); // Submit draft for review
router.delete(
  "/:id/pending-changes",
  protect,
  authorizeRoles("admin", "author"),
  validateParams(articleIdSchema),
  withdrawChanges,
); // Withdraw changes waiting for review

// Admin review routes
router.get(
  "/admin/pending",
  protect,
  authorizeRoles("admin"),
  getPendingArticles,
); // GET pending articles for review
router.post(
  "/:id/approve",
  protect,
  authorizeRoles("admin"),
  validateParams(articleIdSchema),
  validate(approveArticleSchema),
  approveArticle,
); // Approve article, or the changes waiting for it
router.post(
  "/:id/reject",
  protect,
  authorizeRoles("admin"),
  validateParams(articleIdSchema),
  validate(rejectArticleSchema),
  rejectArticle,
); // Reject article, or the changes waiting for it, with reason

export default router;
