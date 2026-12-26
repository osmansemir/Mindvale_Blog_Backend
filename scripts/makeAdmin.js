import "dotenv/config"; // Must come first: the app reads env vars while loading
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import User from "../models/User.js";

/** Promote the user with this email, and describe what happened */
const makeAdmin = async (email) => {
  const user = await User.findOne({ email });
  if (!user) {
    throw new Error(
      `No user is registered with ${email}. Nothing was changed. Register the account first, then run this again.`,
    );
  }
  if (user.role === "admin") {
    return `${user.email} is already an admin. Nothing was changed.`;
  }

  user.role = "admin";
  await user.save();
  return `${user.email} is now an admin.`;
};

const [email, ...extraArgs] = process.argv.slice(2);

if (!email || extraArgs.length > 0) {
  console.error("Usage: pnpm make-admin <email>");
  process.exit(1);
}

// Mongoose would otherwise create missing collections and indexes on connect,
// even in the wrong database
mongoose.set({ autoCreate: false, autoIndex: false });
await connectDB();

try {
  const { name, host, port } = mongoose.connection;
  console.log(`Database: ${name} on ${host}:${port}`);
  console.log(await makeAdmin(email));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
