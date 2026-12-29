import bcrypt from "bcryptjs";
import User from "../models/User.js";
import jwt from "jsonwebtoken";
import { createError } from "../utils/createError.js";
import { JWT_ALGORITHM } from "../middleware/authMiddleware.js";

// Compared when an email is unknown, so that the answer takes as long as for
// a wrong password and doesn't tell which emails have accounts
const UNKNOWN_USER_HASH = bcrypt.hashSync("no-account-has-this-password", 10);

export const registerUser = async (req, res, next) => {
  try {
    const { name, email, password, role } = req.body;

    //  Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) throw createError(400, "Email already registered");

    //  Security: Only allow 'user' or 'author' roles during self-registration
    //  Admin role can only be assigned by existing admins via separate endpoint
    const allowedRoles = ["user", "author"];
    const userRole = allowedRoles.includes(role) ? role : "user";

    //  Create user
    const newUser = new User({ name, email, password, role: userRole });
    await newUser.save();

    //  Return response
    res.status(201).json({ message: "User registered successfully" });
  } catch (error) {
    next(error);
  }
};

export const loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    //  Find user
    const user = await User.findOne({ email }).select("+password");

    //  Compare entered password with stored hash
    const isMatch = user
      ? await user.comparePassword(password)
      : await bcrypt.compare(password, UNKNOWN_USER_HASH).then(() => false);
    if (!isMatch) throw createError(400, "Invalid email or password");

    //  Create a JWT token
    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { algorithm: JWT_ALGORITHM, expiresIn: "1d" }, // expires in 1 day
    );

    //  Send token and user info
    res.status(200).json({
      message: "Login successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    next(error);
  }
};
