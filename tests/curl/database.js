// Protects the data in a real database while the curl tests use it:
//   check FILE            Refuse a database with articles, and remember its users
//   clean FILE [ID...]    Delete what the tests created, by these user IDs too
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import mongoose from "mongoose";

const TEST_EMAIL = /@example\.com$/; // Reserved, so never a real person's

const [action, file, ...ids] = process.argv.slice(2);
mongoose.set({ autoCreate: false, autoIndex: false });

try {
  await mongoose.connect(process.env.MONGO_URI);
  const users = mongoose.connection.collection("users");
  const articles = mongoose.connection.collection("articles");
  // As text, to compare every field including the password hash
  const readOthers = async () =>
    JSON.parse(
      JSON.stringify(
        await users
          .find({ email: { $not: TEST_EMAIL } })
          .sort({ _id: 1 })
          .toArray(),
      ),
    );

  if (action === "check") {
    const found = {
      articles: await articles.countDocuments(),
      "test users": await users.countDocuments({ email: TEST_EMAIL }),
    };
    for (const [name, count] of Object.entries(found)) {
      if (count > 0) {
        throw new Error(`This database has ${count} ${name}. Nothing was run.`);
      }
    }
    const others = await readOthers();
    await writeFile(file, JSON.stringify(others), { mode: 0o600 });
    console.log(
      `Testing on ${mongoose.connection.name}, which has ${others.length} user(s) to keep`,
    );
  } else {
    const testUsers = await users.find({ email: TEST_EMAIL }).toArray();
    const authors = [
      ...testUsers.map(({ _id }) => _id),
      ...ids.map((id) => new mongoose.Types.ObjectId(id)),
    ];
    const removedArticles = await articles.deleteMany({
      author: { $in: authors },
    });
    const removedUsers = await users.deleteMany({ email: TEST_EMAIL });
    console.log(
      `Deleted ${removedArticles.deletedCount} test articles and ${removedUsers.deletedCount} test users`,
    );

    const after = await readOthers();
    for (const user of JSON.parse(await readFile(file, "utf8"))) {
      const now = after.find(({ _id }) => _id === user._id);
      if (!isDeepStrictEqual(now, user)) {
        throw new Error(`User ${user._id} is not as it was before the tests`);
      }
    }
    console.log(
      `All other users are unchanged, ${await articles.countDocuments()} articles left`,
    );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
