import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import Article from "../models/Article.js";
import { createError } from "../utils/createError.js";
import {
  getPaginationParams,
  createPaginationResponse,
} from "../utils/pagination.js";
import {
  createSearchFilter,
  getSortParams,
  parseList,
} from "../utils/queryFilters.js";
import { withReadingMinutes } from "../utils/readingTime.js";

// Unapproved articles are only visible to their author and admins
const canViewUnapproved = (user, authorId) =>
  Boolean(user) &&
  (user.role === "admin" || user._id.toString() === authorId?.toString());

// Author emails are only included for admins
const authorFieldsFor = (user) =>
  user?.role === "admin" ? "name email role" : "name role";

// Reviewer emails are visible to admins only
const reviewerFieldsFor = (user) =>
  user?.role === "admin" ? "name email" : "name";

// Who rejected an author's changes, for responses that include them
const changesReviewerFor = (user) => ({
  path: "pendingChanges.reviewedBy",
  select: reviewerFieldsFor(user),
});

// Lists leave out the full text, which is only sent with a single article
const LIST_FIELDS = "-__v -markdown";
// Who reviewed an article, and why it was rejected, is not for visitors
const REVIEW_FIELDS = ["reviewedBy", "rejectionReason"];
const PUBLIC_LIST_FIELDS = `${LIST_FIELDS} ${REVIEW_FIELDS.map((f) => `-${f}`).join(" ")}`;
const LIST_FIELDS_WITH_CHANGES = `${LIST_FIELDS} +pendingChanges -pendingChanges.changes.markdown`;

// Get all articles with pagination
export const getArticles = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);

    // Build query with optional filters
    const query = {};

    // Featured filter
    if (req.query.featured === "true") query.featured = true;

    // Tags filter
    if (req.query.tags) query.tags = { $in: parseList(req.query.tags) };

    // Language filter
    if (req.query.language) {
      query.language = { $in: parseList(req.query.language) };
    }

    // Search filter (title or description)
    if (req.query.search) {
      const searchFilter = createSearchFilter(req.query.search);
      query.$or = [{ title: searchFilter }, { description: searchFilter }];
    }

    // Author filter
    if (req.query.author) {
      query.author = req.query.author;
    }

    // Status filter - Public only sees approved articles
    // Admins can optionally filter by status
    if (req.user && req.user.role === "admin" && req.query.status) {
      query.status = req.query.status;
    } else {
      query.status = "approved"; // Default: only show approved articles
    }

    // Only approved articles have a publish date
    const dateField = query.status === "approved" ? "publishedAt" : "createdAt";

    // Date range filter
    if (req.query.startDate || req.query.endDate) {
      query[dateField] = {};
      if (req.query.startDate) {
        query[dateField].$gte = new Date(req.query.startDate);
      }
      if (req.query.endDate) {
        query[dateField].$lte = new Date(req.query.endDate);
      }
    }

    // Sort options (default: newest first)
    const { field, order } = getSortParams(req.query, dateField);

    // Execute query with pagination
    const [articles, total] = await Promise.all([
      Article.find(query)
        .sort({ [field]: order })
        .skip(skip)
        .limit(limit)
        .populate("author", authorFieldsFor(req.user)) // Populate author details
        .select(req.user?.role === "admin" ? LIST_FIELDS : PUBLIC_LIST_FIELDS),
      Article.countDocuments(query),
    ]);

    // Return paginated response
    res.json(createPaginationResponse(articles, total, page, limit));
  } catch (err) {
    next(err);
  }
};

// Get all slugs
export const getSlugs = async (req, res, next) => {
  try {
    const articles = await Article.find({ status: "approved" }).select("slug");
    res.json(articles);
  } catch (err) {
    next(err);
  }
};

// Get all tags
export const getTags = async (req, res, next) => {
  try {
    res.json(await Article.distinct("tags", { status: "approved" }));
  } catch (err) {
    next(err);
  }
};

// Get User articles with pagination
export const getUserArticles = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);

    const query = { author: req.params.id };
    const canViewAll = canViewUnapproved(req.user, req.params.id);
    if (!canViewAll) query.status = "approved";

    // Sort options (default: newest first). Drafts have no publish date
    const { field, order } = getSortParams(
      req.query,
      canViewAll ? "createdAt" : "publishedAt",
    );

    // Execute query with pagination
    const [articles, total] = await Promise.all([
      Article.find(query)
        .sort({ [field]: order })
        .skip(skip)
        .limit(limit)
        .populate("author", authorFieldsFor(req.user)) // Populate author details
        .populate(changesReviewerFor(req.user))
        .select(canViewAll ? LIST_FIELDS_WITH_CHANGES : PUBLIC_LIST_FIELDS),
      Article.countDocuments(query),
    ]);

    // Return paginated response
    res.json(createPaginationResponse(articles, total, page, limit));
  } catch (err) {
    next(err);
  }
};

// Find the one article matching the filter, as far as the user may see it
const findVisibleArticle = async (filter, user) => {
  const article = await Article.findOne(filter)
    .populate("author", authorFieldsFor(user)) // Populate author details
    .populate(changesReviewerFor(user))
    .select("-__v +pendingChanges");
  const canViewAll = canViewUnapproved(user, article?.author?._id);
  if (!article || (article.status !== "approved" && !canViewAll)) {
    throw createError(404, "Article not found");
  }

  if (canViewAll) return article;

  const visible = article.toJSON();
  for (const field of ["pendingChanges", ...REVIEW_FIELDS]) {
    delete visible[field];
  }
  return visible;
};

// Get a single article by slug
export const getArticle = async (req, res, next) => {
  try {
    res.json(await findVisibleArticle({ slug: req.params.slug }, req.user));
  } catch (err) {
    next(err);
  }
};

// Get a single article by Id
export const getArticleById = async (req, res, next) => {
  try {
    res.json(await findVisibleArticle({ _id: req.params.id }, req.user));
  } catch (err) {
    next(err);
  }
};

// Create a new article
export const createArticle = async (req, res, next) => {
  const { title, slug, tags, description, markdown, language } = req.body;

  const newArticle = new Article(
    withReadingMinutes({
      title,
      slug,
      tags,
      description,
      markdown,
      language,
      author: req.user._id,
    }),
  );

  try {
    const savedArticle = await newArticle.save();
    // Populate author details before returning
    await savedArticle.populate("author", "name email role");
    res.status(201).json(savedArticle);
  } catch (err) {
    next(err);
  }
};

const createEditConflict = () =>
  createError(
    409,
    "This article changed while you were editing it. Load it again and retry.",
  );

/**
 * Keep an author's edit to an approved article waiting for review, together
 * with any changes that already are
 * @returns {Promise<Article>} The live article, with its waiting changes if any
 */
const queueChanges = async (article, edit) => {
  const { pendingChanges, ...live } = article.toObject();
  const changes = Object.fromEntries(
    Object.entries({ ...pendingChanges?.changes, ...edit }).filter(
      ([field, value]) => !isDeepStrictEqual(value, live[field]),
    ),
  );
  const update =
    Object.keys(changes).length > 0
      ? {
          $set: {
            pendingChanges: {
              changes,
              revision: randomUUID(),
              submittedAt: new Date(),
            },
          },
        }
      : { $unset: { pendingChanges: 1 } };

  const updatedArticle = await Article.findOneAndUpdate(
    {
      _id: article._id,
      // Matches only if nobody edited or reviewed the changes since they were read
      "pendingChanges.revision": pendingChanges?.revision ?? null,
      "pendingChanges.status": pendingChanges?.status ?? null,
    },
    update,
    // The live article is unchanged, so its updatedAt stays as it is
    { returnDocument: "after", runValidators: true, timestamps: false },
  )
    .populate("author", "name email role")
    .select("-__v +pendingChanges");
  if (!updatedArticle) throw createEditConflict();
  return updatedArticle;
};

/**
 * Build the update for an admin's direct edit. Changes an author has waiting
 * were compared with the old live article: those the edit now matches are
 * dropped, and the rest get a new revision, so that a review of the old
 * comparison is refused and cannot undo the admin's edit.
 * @returns {Object} MongoDB update
 */
const withWaitingChangesUpdated = (article, fields) => {
  const { pendingChanges, ...live } = article.toObject();
  if (!pendingChanges) return { $set: fields };

  const newLive = { ...live, ...fields };
  const changes = Object.fromEntries(
    Object.entries(pendingChanges.changes ?? {}).filter(
      ([field, value]) =>
        value !== undefined && !isDeepStrictEqual(value, newLive[field]),
    ),
  );
  if (Object.keys(changes).length === 0) {
    return { $set: fields, $unset: { pendingChanges: 1 } };
  }
  return {
    $set: {
      ...fields,
      "pendingChanges.changes": changes,
      "pendingChanges.revision": randomUUID(),
    },
  };
};

// Update an article
export const updateArticle = async (req, res, next) => {
  try {
    // Protected fields that users cannot modify
    const protectedFields = [
      "author",
      "createdAt",
      "updatedAt",
      "_id",
      "__v",
      "status",
      "submittedAt",
      "reviewedAt",
      "reviewedBy",
      "rejectionReason",
      "pendingChanges",
      "readingMinutes",
      "publishedAt",
    ];

    // Only admins choose which articles are featured. Authors' forms may
    // still send the field, so it is ignored rather than refused.
    if (req.user.role !== "admin") protectedFields.push("featured");

    // Filter out protected fields from request body
    const updateData = Object.keys(req.body)
      .filter((key) => !protectedFields.includes(key))
      .reduce((obj, key) => {
        obj[key] = req.body[key];
        return obj;
      }, {});

    // Check if there's anything left to update
    if (Object.keys(updateData).length === 0) {
      throw createError(400, "No valid fields to update");
    }

    const article = await Article.findById(req.params.id).select(
      "+pendingChanges",
    );
    if (!article) throw createError(404, "Article not found");

    // Authors' edits to an approved article need an admin's approval
    if (article.status === "approved" && req.user.role !== "admin") {
      const queued = await queueChanges(article, updateData);
      return res.status(queued.pendingChanges ? 202 : 200).json(queued);
    }

    const fields = withReadingMinutes(updateData);
    const updatedArticle = await Article.findOneAndUpdate(
      // An approval in the meantime must not let this edit skip the review
      {
        _id: article._id,
        // Articles stored before statuses existed count as drafts
        status:
          article.status === "draft"
            ? { $in: ["draft", null] }
            : article.status,
        // Matches only if the author's waiting changes are still as read
        "pendingChanges.revision": article.pendingChanges?.revision ?? null,
      },
      withWaitingChangesUpdated(article, fields),
      { returnDocument: "after", runValidators: true }, // return the updated doc
    )
      .populate("author", "name email role") // Populate author details
      .select("-__v");
    if (!updatedArticle) throw createEditConflict();

    res.json(updatedArticle);
  } catch (err) {
    next(err);
  }
};

// Delete an article
export const deleteArticle = async (req, res, next) => {
  try {
    // Like their edits, removing a published article is up to an admin
    const filter = { _id: req.params.id };
    if (req.user.role !== "admin") filter.status = { $ne: "approved" };

    const deleted = await Article.findOneAndDelete(filter);
    if (!deleted) {
      const exists = await Article.exists({ _id: req.params.id });
      throw exists
        ? createError(403, "Only an admin can delete a published article")
        : createError(404, "Article not found");
    }
    res.json({ message: "Article deleted successfully" });
  } catch (err) {
    next(err);
  }
};

// Get author's own articles (including drafts and rejected)
export const getMyArticles = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);

    const query = { author: req.user._id };

    // Optional status filter for author's own articles
    if (req.query.status) {
      query.status = req.query.status;
    }

    // Sort options (default: newest first)
    const { field, order } = getSortParams(req.query);

    // Execute query with pagination
    const [articles, total] = await Promise.all([
      Article.find(query)
        .sort({ [field]: order })
        .skip(skip)
        .limit(limit)
        .populate("author", "name email role")
        .populate("reviewedBy", reviewerFieldsFor(req.user))
        .populate(changesReviewerFor(req.user))
        .select(LIST_FIELDS_WITH_CHANGES),
      Article.countDocuments(query),
    ]);

    res.json(createPaginationResponse(articles, total, page, limit));
  } catch (err) {
    next(err);
  }
};

// Submit draft for review (Author only)
export const submitForReview = async (req, res, next) => {
  try {
    const article = await Article.findById(req.params.id);

    if (!article) throw createError(404, "Article not found");

    // Check ownership
    if (article.author.toString() !== req.user._id.toString()) {
      throw createError(403, "You can only submit your own articles");
    }

    // Can only submit drafts or rejected articles
    if (!["draft", "rejected"].includes(article.status)) {
      throw createError(
        400,
        `Cannot submit article with status: ${article.status}`,
      );
    }

    article.status = "pending";
    article.submittedAt = new Date();
    article.rejectionReason = null; // Clear previous rejection reason
    await article.save();

    await article.populate("author", "name email role");

    res.json({
      message: "Article submitted for review",
      article,
    });
  } catch (err) {
    next(err);
  }
};

// Withdraw changes waiting for review (Author only)
export const withdrawChanges = async (req, res, next) => {
  try {
    const article = await Article.findById(req.params.id);

    if (!article) throw createError(404, "Article not found");

    // Check ownership
    if (article.author.toString() !== req.user._id.toString()) {
      throw createError(403, "You can only withdraw changes to your own articles");
    }

    const updatedArticle = await Article.findOneAndUpdate(
      { _id: article._id, "pendingChanges.status": "pending" },
      { $unset: { pendingChanges: 1 } },
      { returnDocument: "after", timestamps: false },
    )
      .populate("author", "name email role")
      .select("-__v");
    if (!updatedArticle) {
      throw createError(400, "No changes are waiting for review");
    }

    res.json({ message: "Changes withdrawn", article: updatedArticle });
  } catch (err) {
    next(err);
  }
};

// Every edit of a new article sets updatedAt, so it identifies the version
const getArticleRevision = (article) =>
  article.updatedAt?.toISOString() ?? "never-updated";

// Get new articles and changes waiting for review (Admin only)
export const getPendingArticles = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);

    const query = {
      $or: [{ status: "pending" }, { "pendingChanges.status": "pending" }],
    };

    const { field, order } = getSortParams(req.query, "submittedAt");
    // Waiting changes have their own submission date
    const sortKey =
      field === "submittedAt"
        ? { $ifNull: ["$pendingChanges.submittedAt", "$submittedAt"] }
        : `$${field}`;

    const [items, total] = await Promise.all([
      Article.aggregate([
        { $match: query },
        { $addFields: { sortKey } },
        { $sort: { sortKey: order, _id: order } },
        { $skip: skip },
        { $limit: limit },
        {
          $project: {
            sortKey: 0,
            __v: 0,
            markdown: 0,
            "pendingChanges.changes.markdown": 0,
          },
        },
      ]),
      Article.countDocuments(query),
    ]);
    const articles = await Article.populate(
      items.map((item) => Article.hydrate(item)),
      { path: "author", select: "name email role" },
    );
    const queue = articles.map((article) => ({
      ...article.toJSON(),
      ...(article.status === "pending"
        ? { reviewType: "new", revision: getArticleRevision(article) }
        : {
            reviewType: "changes",
            revision: article.pendingChanges.revision,
          }),
    }));

    res.json(createPaginationResponse(queue, total, page, limit));
  } catch (err) {
    next(err);
  }
};

const createOutdatedReview = () =>
  createError(
    409,
    "This was edited or reviewed after you opened it. Load the latest version.",
  );

const hasWaitingChanges = (article) =>
  article.pendingChanges?.status === "pending";

// Load an article that is new, or has changes, waiting for review
const findArticleToReview = async (id) => {
  const article = await Article.findById(id).select("+pendingChanges");
  if (!article) throw createError(404, "Article not found");
  if (article.status !== "pending" && !hasWaitingChanges(article)) {
    throw createError(400, "Nothing is waiting for review on this article");
  }
  return article;
};

/**
 * Approve or reject a new article. The revision is optional, but only with it
 * is the review refused when the author has edited since.
 */
const reviewNewArticle = async (article, revision, review) => {
  if (revision && revision !== getArticleRevision(article)) {
    throw createOutdatedReview();
  }
  const reviewedArticle = await Article.findOneAndUpdate(
    {
      _id: article._id,
      status: "pending",
      ...(revision && { updatedAt: article.updatedAt ?? null }),
    },
    review,
    { returnDocument: "after", runValidators: true },
  );
  if (!reviewedArticle) throw createOutdatedReview();
  return reviewedArticle;
};

// Approve or reject waiting changes, only if the revision is their latest
const reviewChanges = async (article, revision, review, options) => {
  if (!revision) {
    throw createError(400, "The revision you reviewed is required");
  }
  const reviewedArticle = await Article.findOneAndUpdate(
    {
      _id: article._id,
      "pendingChanges.revision": revision,
      "pendingChanges.status": "pending",
    },
    review,
    { returnDocument: "after", runValidators: true, ...options },
  ).select("+pendingChanges");
  if (!reviewedArticle) throw createOutdatedReview();
  return reviewedArticle;
};

// Apply waiting changes to the live article
const approveChanges = async (article, revision, reviewer) => {
  const { changes } = article.toObject().pendingChanges;
  try {
    return await reviewChanges(article, revision, {
      $set: {
        ...withReadingMinutes(changes),
        // Articles from before publish dates get theirs from the previous review
        publishedAt:
          article.publishedAt ?? article.reviewedAt ?? article.createdAt,
        reviewedAt: new Date(),
        reviewedBy: reviewer._id,
      },
      $unset: { pendingChanges: 1 },
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    throw createError(
      409,
      `Another article already uses the slug "${changes.slug}". Nothing was changed.`,
    );
  }
};

// Reject waiting changes, leaving the live article as it is
const rejectChanges = (article, revision, reason, reviewer) =>
  reviewChanges(
    article,
    revision,
    {
      $set: {
        "pendingChanges.status": "rejected",
        "pendingChanges.rejectionReason": reason,
        "pendingChanges.reviewedAt": new Date(),
        "pendingChanges.reviewedBy": reviewer._id,
      },
    },
    { timestamps: false },
  );

const populateReview = (article, user) =>
  article.populate([
    { path: "author", select: "name email role" },
    { path: "reviewedBy", select: reviewerFieldsFor(user) },
    changesReviewerFor(user),
  ]);

// Approve an article, or the changes waiting for it (Admin only)
export const approveArticle = async (req, res, next) => {
  try {
    const { revision } = req.body;
    const article = await findArticleToReview(req.params.id);
    const isChange = hasWaitingChanges(article);

    const reviewedArticle = isChange
      ? await approveChanges(article, revision, req.user)
      : await reviewNewArticle(article, revision, {
          status: "approved",
          publishedAt: article.publishedAt ?? new Date(),
          reviewedAt: new Date(),
          reviewedBy: req.user._id,
          rejectionReason: null,
        });

    res.json({
      message: `${isChange ? "Changes" : "Article"} approved successfully`,
      article: await populateReview(reviewedArticle, req.user),
    });
  } catch (err) {
    next(err);
  }
};

// Reject an article, or the changes waiting for it (Admin only)
export const rejectArticle = async (req, res, next) => {
  try {
    const { reason, revision } = req.body;

    if (!reason || reason.trim().length === 0) {
      throw createError(400, "Rejection reason is required");
    }

    const article = await findArticleToReview(req.params.id);
    const isChange = hasWaitingChanges(article);

    const reviewedArticle = isChange
      ? await rejectChanges(article, revision, reason, req.user)
      : await reviewNewArticle(article, revision, {
          status: "rejected",
          reviewedAt: new Date(),
          reviewedBy: req.user._id,
          rejectionReason: reason,
        });

    res.json({
      message: `${isChange ? "Changes" : "Article"} rejected`,
      article: await populateReview(reviewedArticle, req.user),
    });
  } catch (err) {
    next(err);
  }
};
