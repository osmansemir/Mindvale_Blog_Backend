const WORDS_PER_MINUTE = 200;

/**
 * Estimate how long a text takes to read
 * @param {string} markdown - Full text of an article
 * @returns {number} Whole minutes, at least 1
 */
export const getReadingMinutes = (markdown) => {
  const words = markdown.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
};

/**
 * Add the reading time to fields about to be saved, if they change the text
 * @param {Object} fields - Article fields
 * @returns {Object} The fields, with readingMinutes if there is a text
 */
export const withReadingMinutes = (fields) =>
  fields.markdown === undefined
    ? fields
    : { ...fields, readingMinutes: getReadingMinutes(fields.markdown) };
