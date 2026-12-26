const SENSITIVE_KEY = /password|token|secret|authorization|cookie/i;

/**
 * Copy a value with sensitive fields masked, so it is safe to log
 * @param {unknown} value - Value to copy
 * @returns {unknown} Copy with sensitive fields replaced
 */
export const redact = (value) => {
  if (Array.isArray(value)) return value.map(redact);
  if (value === null || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? "[REDACTED]" : redact(item),
    ]),
  );
};
