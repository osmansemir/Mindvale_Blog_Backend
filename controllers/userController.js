import Article from "../models/Article.js";
import User from "../models/User.js";
import { createError } from "../utils/createError.js";

export const getUsers = async (req, res, next) => {
  try {
    const users = await User.find().select("-password");
    res.json(users);
  } catch (err) {
    next(err);
  }
};

export const getUserByID = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select("-password");
    if (!user) throw createError(404, "User not found");
    res.json(user);
  } catch (err) {
    next(err);
  }
};

// Keep what is published, and delete everything else the user wrote
const removeUnpublishedWork = async (author) => {
  await Article.deleteMany({ author, status: { $ne: "approved" } });
  await Article.updateMany(
    { author },
    { $unset: { pendingChanges: 1 } },
    { timestamps: false }, // The live articles don't change
  );
};

export const deleteUser = async (req, res, next) => {
  try {
    // An admin always remains: only another admin can remove one
    if (req.params.id === req.user._id.toString()) {
      throw createError(
        403,
        "Cannot delete your own account here. Ask another admin to do this.",
      );
    }

    // Before the account, so that deleting it again can finish a failed attempt
    await removeUnpublishedWork(req.params.id);
    const deleted = await User.findByIdAndDelete(req.params.id);
    if (!deleted) throw createError(404, "User not found");
    // Again, for anything the user saved while the account still worked
    await removeUnpublishedWork(req.params.id);
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    next(err);
  }
};

// Self-upgrade to author (any authenticated user)
export const upgradeToAuthor = async (req, res, next) => {
  try {
    const userId = req.user._id;

    // Check if user is already an author or admin
    if (req.user.role === "author" || req.user.role === "admin") {
      throw createError(400, `You are already an ${req.user.role}`);
    }

    // Update user role to author
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { role: "author" },
      { returnDocument: "after" },
    ).select("-password");

    res.json({
      message: "Successfully upgraded to author",
      user: updatedUser,
    });
  } catch (err) {
    next(err);
  }
};

// Admin-only: Update any user's role
export const updateUserRole = async (req, res, next) => {
  try {
    const { role } = req.body;
    const targetUserId = req.params.id;

    // Validate role
    const validRoles = ["user", "author", "admin"];
    if (!role || !validRoles.includes(role)) {
      throw createError(400, "Invalid role. Must be: user, author, or admin");
    }

    // Prevent admin from changing their own role (safety measure)
    if (targetUserId === req.user._id.toString()) {
      throw createError(
        403,
        "Cannot change your own role. Ask another admin to do this.",
      );
    }

    // Find and update user
    const updatedUser = await User.findByIdAndUpdate(
      targetUserId,
      { role },
      { returnDocument: "after" },
    ).select("-password");

    if (!updatedUser) throw createError(404, "User not found");

    res.json({
      message: `User role updated to ${role}`,
      user: updatedUser,
    });
  } catch (err) {
    next(err);
  }
};
