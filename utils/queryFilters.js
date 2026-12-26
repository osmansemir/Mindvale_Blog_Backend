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
