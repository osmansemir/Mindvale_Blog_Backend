import "dotenv/config"; // Must come first: the app reads env vars while loading
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Article from "../models/Article.js";
import { getReadingMinutes } from "../utils/readingTime.js";

const USAGE = `Usage: pnpm fill-fields [--write]

Fills in fields that articles from before those fields existed don't have.
Shows what it would change, and only changes it with --write.`;

const readOptions = () => {
  try {
    return parseArgs({ options: { write: { type: "boolean" } } }).values;
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exit(1);
  }
};

/** The fields to fill in on an article, with their new values */
const getMissingFields = (article) => ({
  ...(article.readingMinutes == null && {
    readingMinutes: getReadingMinutes(article.markdown),
  }),
  ...(article.status === "approved" &&
    article.publishedAt == null && {
      publishedAt: article.reviewedAt ?? article.createdAt,
    }),
});

const findUpdates = async () => {
  const updates = [];
  // Lean, because models add defaults that hide which fields are missing
  for await (const article of Article.find().sort({ _id: 1 }).lean()) {
    const fields = getMissingFields(article);
    const names = Object.keys(fields);
    if (names.length === 0) continue;
    updates.push({
      _id: article._id,
      slug: article.slug,
      fields,
      previous: Object.fromEntries(
        names.map((name) => [name, article[name] ?? null]),
      ),
    });
  }
  return updates;
};

const formatValue = (value) =>
  value instanceof Date ? value.toISOString() : value;

const describeUpdate = ({ slug, fields }) => {
  const values = Object.entries(fields).map(
    ([name, value]) => `${name} ${formatValue(value)}`,
  );
  return `  ${slug}: ${values.join(", ")}`;
};

/** Write the fields, except those that got another value in the meantime */
const writeUpdates = (updates) =>
  Article.bulkWrite(
    updates.map(({ _id, fields, previous }) => ({
      updateOne: {
        filter: { _id, ...previous },
        update: { $set: fields },
        // updatedAt says when somebody edited the article, and names its revision
        timestamps: false,
      },
    })),
  );

const fillFields = async ({ write }) => {
  const updates = await findUpdates();
  if (updates.length === 0) {
    console.log("Every article is up to date. Nothing was changed.");
    return;
  }

  console.log(updates.map(describeUpdate).join("\n"));
  if (!write) {
    console.log(
      `${updates.length} articles would be updated. Nothing was changed. Add --write to update them.`,
    );
    return;
  }
  const { modifiedCount } = await writeUpdates(updates);
  console.log(`Updated ${modifiedCount} articles.`);
  if (modifiedCount < updates.length) {
    throw new Error(
      "Some articles were edited in the meantime. Run this again to check them.",
    );
  }
};

const options = readOptions();

// Mongoose would otherwise create missing collections and indexes on connect,
// even in the wrong database
mongoose.set({ autoCreate: false, autoIndex: false });
await connectDB();

try {
  const { name, host, port } = mongoose.connection;
  console.log(`Database: ${name} on ${host}:${port}`);
  await fillFields(options);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
