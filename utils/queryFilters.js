// Repeated query params (?tag=a&tag=b) arrive as arrays, single ones as strings
const toArray = (value) => (Array.isArray(value) ? value : [value]);

/**
 * Parse a comma-separated and/or repeated query param into a list
 * @param {string|string[]} value - Raw query value
 * @returns {string[]} Individual values
 */
export const parseList = (value) =>
  toArray(value).flatMap((item) => item.split(","));

/**
 * Build a case-insensitive filter matching the search text literally
 * @param {string|string[]} value - Raw query value
 * @returns {Object} MongoDB $regex filter
 */
export const createSearchFilter = (value) => ({
  $regex: toArray(value)
    .join(" ")
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  $options: "i",
});

// Sorting by any other field could hint at values the caller cannot see
const SORTABLE_FIELDS = [
  "title",
  "slug",
  "description",
  "featured",
  "status",
  "author",
  "createdAt",
  "updatedAt",
  "submittedAt",
  "reviewedAt",
  "publishedAt",
];

/**
 * Read the sort options of an article list, newest first by default
 * @param {Object} query - Request query object
 * @param {string} defaultField - Used when sortBy is missing or not allowed
 * @returns {{field: string, order: 1|-1}} Field and direction to sort by
 */
export const getSortParams = (query, defaultField = "createdAt") => ({
  field: SORTABLE_FIELDS.includes(query.sortBy) ? query.sortBy : defaultField,
  order: query.order === "asc" ? 1 : -1,
});
