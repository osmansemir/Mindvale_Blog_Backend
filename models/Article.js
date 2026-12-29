import mongoose from "mongoose";
import { DEFAULT_LANGUAGE } from "../utils/language.js";

// An author's edits to an approved article, waiting for review or rejected
const pendingChangesSchema = new mongoose.Schema(
  {
    // Proposed values, only for the fields that differ from the live article
    changes: {
      title: String,
      slug: String,
      tags: { type: [String], default: undefined },
      description: String,
      markdown: String,
      language: String,
      featured: Boolean,
    },
    // Replaced on every edit, so a review can name the version it is about
    revision: { type: String, required: true },
    status: { type: String, enum: ["pending", "rejected"], default: "pending" },
    submittedAt: { type: Date, required: true },
    // Set when an admin rejects the changes
    rejectionReason: String,
    reviewedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  // Changes to only the text are an empty object in lists, not a missing one
  { _id: false, minimize: false },
);

const articleSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true, // no two slugs can be the same
      lowercase: true, // normalize for URLs
      trim: true,
    },
    tags: {
      type: [String],
      default: [],
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    markdown: {
      type: String,
      required: true,
    },
    language: {
      type: String,
      default: DEFAULT_LANGUAGE,
    },
    // Calculated from the markdown whenever it changes
    readingMinutes: Number,
    featured: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["draft", "pending", "approved", "rejected"],
      default: "draft",
    },
    rejectionReason: {
      type: String,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    // Set by the first approval and never changed afterwards
    publishedAt: {
      type: Date,
      default: null,
    },
    pendingChanges: {
      type: pendingChangesSchema,
      select: false, // Never public: only load it for the author and admins
    },
  },
  {
    timestamps: true, // adds createdAt and updatedAt automatically
    toJSON: {
      // A populated author is null if their account was deleted
      transform: (doc, article) => {
        if (article.author === null) article.author = { name: "Former author" };
        return article;
      },
    },
  },
);

// Indexes for the lists and the review queue
articleSchema.index({ status: 1, publishedAt: -1 });
articleSchema.index({ author: 1, createdAt: -1 });
articleSchema.index({ tags: 1 });
articleSchema.index({ "pendingChanges.status": 1 }, { sparse: true });

export default mongoose.model("Article", articleSchema);
