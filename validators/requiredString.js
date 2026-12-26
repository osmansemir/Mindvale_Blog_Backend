import { z } from "zod";

/**
 * String schema with separate messages for missing and non-string values
 * @param {string} requiredMessage - Shown when the value is missing
 * @param {string} typeMessage - Shown when the value is not a string
 */
export const requiredString = (requiredMessage, typeMessage) =>
  z.string({
    error: (issue) =>
      issue.input === undefined ? requiredMessage : typeMessage,
  });
