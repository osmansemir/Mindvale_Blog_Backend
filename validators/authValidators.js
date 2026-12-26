import bcrypt from "bcryptjs";
import { z } from "zod";
import { requiredString } from "./requiredString.js";

/**
 * Validation schema for user registration
 */
export const registerSchema = z.object({
  name: requiredString("Name is required", "Name must be a string")
    .min(2, "Name must be at least 2 characters")
    .max(50, "Name must not exceed 50 characters")
    .trim(),

  email: requiredString("Email is required", "Email must be a string")
    .email("Invalid email format")
    .toLowerCase()
    .trim(),

  password: requiredString("Password is required", "Password must be a string")
    .min(8, { error: "Password must be at least 8 characters", abort: true })
    // bcrypt ignores anything past 72 bytes, so it would never be checked
    .refine((password) => !bcrypt.truncates(password), {
      error: "Password must not exceed 72 bytes",
    })
    .regex(/\S/, "Password must not be made only of spaces"),

  role: z
    .enum(["user", "author"], {
      error: "Role must be either 'user' or 'author'",
    })
    .optional(),
});

/**
 * Validation schema for user login
 */
export const loginSchema = z.object({
  email: requiredString("Email is required", "Email must be a string")
    .email("Invalid email format")
    .toLowerCase()
    .trim(),

  password: requiredString(
    "Password is required",
    "Password must be a string",
  ).min(1, "Password is required"),
});
