import { ZodError } from "zod";

/**
 * Validation middleware factory
 * @param {ZodSchema} schema - Zod schema to validate against
 * @returns {Function} Express middleware function
 */
export const validate = (schema) => {
  return (req, res, next) => {
    try {
      // Keep only validated fields so unknown keys (e.g. "$set") never reach controllers
      req.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        // Format Zod errors for client-friendly response
        const errors = error.issues.map((err) => ({
          field: err.path.join("."),
          message: err.message,
        }));

        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Validation failed",
          errors,
        });
      }

      // Pass other errors to error handler
      next(error);
    }
  };
};

/**
 * Validation middleware for request params
 * @param {ZodSchema} schema - Zod schema to validate against
 * @returns {Function} Express middleware function
 */
export const validateParams = (schema) => {
  return (req, res, next) => {
    try {
      schema.parse(req.params);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const errors = error.issues.map((err) => ({
          field: err.path.join("."),
          message: err.message,
        }));

        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Invalid request parameters",
          errors,
        });
      }

      next(error);
    }
  };
};

/**
 * Validation middleware for the query string. Express 5 does not let the
 * query be replaced, so it is only checked.
 * @param {ZodSchema} schema - Zod schema to validate against
 * @returns {Function} Express middleware function
 */
export const validateQuery = (schema) => {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (result.success) return next();

    return res.status(400).json({
      success: false,
      statusCode: 400,
      message: "Invalid query parameters",
      errors: result.error.issues.map((err) => ({
        field: err.path.join("."),
        message: err.message,
      })),
    });
  };
};
