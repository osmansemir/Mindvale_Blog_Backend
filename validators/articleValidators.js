import { z } from "zod";
import { DEFAULT_LANGUAGE } from "../utils/language.js";
import { requiredString } from "./requiredString.js";

const LANGUAGE_MESSAGE = 'Language must be two lowercase letters, such as "en"';

/** Two-letter language code */
export const languageSchema = z
  .string(LANGUAGE_MESSAGE)
  .regex(/^[a-z]{2}$/, LANGUAGE_MESSAGE);

// Paths under /articles that a slug would hide, so no article can use them
export const RESERVED_SLUGS = ["slugs", "tags", "by-id", "user", "my", "admin"];

/** Rules of a slug, added to a string schema */
const slugRules = (schema) =>
  schema
    .min(3, "Slug must be at least 3 characters")
    .max(200, "Slug must not exceed 200 characters")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must be lowercase, alphanumeric, and can contain hyphens",
    )
    .refine((slug) => !RESERVED_SLUGS.includes(slug), {
      error: (issue) => `The slug "${issue.input}" is reserved`,
    })
    .trim();

const ARTICLE_STATUSES = ["draft", "pending", "approved", "rejected"];
const OBJECT_ID = /^[a-f\d]{24}$/i;

/** A query value that must appear at most once */
const singleValue = (message) => z.string(message);

/**
 * Validation schema for the filters of article lists. Other keys pass through.
 * Express 5 parses queries into strings already, but checking them here
 * keeps operators like $ne away from MongoDB if that ever changes.
 */
export const articleListQuerySchema = z.looseObject({
  author: singleValue("Author must be given once")
    .regex(OBJECT_ID, "Invalid author ID format")
    .optional(),
  status: z
    .enum(ARTICLE_STATUSES, {
      error: `Status must be one of: ${ARTICLE_STATUSES.join(", ")}`,
    })
    .optional(),
  startDate: singleValue("Start date must be given once")
    .refine((date) => !Number.isNaN(Date.parse(date)), "Invalid start date")
    .optional(),
  endDate: singleValue("End date must be given once")
    .refine((date) => !Number.isNaN(Date.parse(date)), "Invalid end date")
    .optional(),
});

/**
 * Validation schema for creating an article
 */
export const createArticleSchema = z.object({
  title: requiredString("Title is required", "Title must be a string")
    .min(3, "Title must be at least 3 characters")
    .max(200, "Title must not exceed 200 characters")
    .trim(),

  slug: slugRules(requiredString("Slug is required", "Slug must be a string")),

  description: requiredString(
    "Description is required",
    "Description must be a string",
  )
    .min(10, "Description must be at least 10 characters")
    .max(500, "Description must not exceed 500 characters")
    .trim(),

  markdown: requiredString(
    "Markdown content is required",
    "Markdown must be a string",
  )
    .min(10, "Markdown content must be at least 10 characters")
    .max(100000, "Markdown content must not exceed 100,000 characters"),

  tags: z
    .array(
      z
        .string()
        .min(1, "Tag must not be empty")
        .max(30, "Tag must not exceed 30 characters")
        .trim(),
    )
    .max(10, "Cannot have more than 10 tags")
    .optional()
    .default([]),

  language: languageSchema.optional().default(DEFAULT_LANGUAGE),

  featured: z.boolean().optional().default(false),
});

/**
 * Validation schema for updating an article
 * All fields are optional, but at least one must be provided
 */
export const updateArticleSchema = z
  .object({
    title: z
      .string()
      .min(3, "Title must be at least 3 characters")
      .max(200, "Title must not exceed 200 characters")
      .trim()
      .optional(),

    slug: slugRules(z.string()).optional(),

    description: z
      .string()
      .min(10, "Description must be at least 10 characters")
      .max(500, "Description must not exceed 500 characters")
      .trim()
      .optional(),

    markdown: z
      .string()
      .min(10, "Markdown content must be at least 10 characters")
      .max(100000, "Markdown content must not exceed 100,000 characters")
      .optional(),

    tags: z
      .array(
        z
          .string()
          .min(1, "Tag must not be empty")
          .max(30, "Tag must not exceed 30 characters")
          .trim(),
      )
      .max(10, "Cannot have more than 10 tags")
      .optional(),

    language: languageSchema.optional(),

    featured: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

/**
 * Validation schema for article ID parameter
 */
export const articleIdSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid article ID format"),
});

/**
 * Validation schema for article slug parameter
 */
export const articleSlugSchema = z.object({
  slug: z
    .string()
    .min(1, "Slug is required")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Invalid slug format. Must be lowercase, alphanumeric, and can contain hyphens",
    ),
});

// Names the version that was reviewed, as given in the review queue
const revision = z
  .string("Revision must be a string")
  .min(1, "Revision must not be empty")
  .optional();

/**
 * Validation schema for approving an article. The body itself is optional.
 */
export const approveArticleSchema = z.object({ revision }).default({});

/**
 * Validation schema for rejecting an article
 */
export const rejectArticleSchema = z.object({
  reason: requiredString(
    "Rejection reason is required",
    "Rejection reason must be a string",
  )
    .min(10, "Rejection reason must be at least 10 characters")
    .max(500, "Rejection reason must not exceed 500 characters")
    .trim(),
  revision,
});
