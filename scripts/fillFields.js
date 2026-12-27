import "dotenv/config"; // Must come first: the app reads env vars while loading
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Article from "../models/Article.js";
import { DEFAULT_LANGUAGE } from "../utils/language.js";
import { getReadingMinutes } from "../utils/readingTime.js";
import { languageSchema } from "../validators/articleValidators.js";

const USAGE = `Usage: pnpm fill-fields [--language CODE=SLUG,SLUG...]... [--write]

Fills in fields that articles from before those fields existed don't have.
Articles become English ("${DEFAULT_LANGUAGE}"), except those named with --language.
Shows what it would change, and only changes it with --write.`;

/**
 * Read the languages given for articles
 * @param {string[]} values - Each like "de=first-slug,second-slug"
 * @returns {Map<string, string>} Language by slug
 */
const parseLanguages = (values) => {
  const languages = new Map();
  for (const value of values) {
    const [code, slugs, ...rest] = value.split("=");
    if (!slugs || rest.length > 0) {
      throw new Error(`"${value}" does not name a language and its articles.`);
    }
    const { success, error } = languageSchema.safeParse(code);
    if (!success) throw new Error(error.issues[0].message);

    for (const slug of slugs.split(",")) {
      if (languages.has(slug)) {
        throw new Error(`"${slug}" is named with more than one language.`);
      }
      languages.set(slug, code);
    }
  }
  return languages;
};

const readOptions = () => {
  try {
    const { values } = parseArgs({
      options: {
        write: { type: "boolean" },
        language: { type: "string", multiple: true, default: [] },
      },
    });
    return { write: values.write, languages: parseLanguages(values.language) };
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exit(1);
  }
};

/** The fields to change on an article, with their new values */
const getNewFields = (article, languages) => {
  // Naming an article also corrects a language it already has
  const language =
    languages.get(article.slug) ?? article.language ?? DEFAULT_LANGUAGE;
  return {
    ...(article.readingMinutes == null && {
      readingMinutes: getReadingMinutes(article.markdown),
    }),
    ...(article.status === "approved" &&
      article.publishedAt == null && {
        publishedAt: article.reviewedAt ?? article.createdAt,
      }),
    ...(language !== article.language && { language }),
  };
};

const findUpdates = async (languages) => {
  const unknownSlugs = new Set(languages.keys());
  const updates = [];
  // Lean, because models add defaults that hide which fields are missing
  for await (const article of Article.find().sort({ _id: 1 }).lean()) {
    const fields = getNewFields(article, languages);
    unknownSlugs.delete(article.slug);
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
  if (unknownSlugs.size > 0) {
    throw new Error(
      `No article has the slug ${[...unknownSlugs].join(", ")}. Nothing was changed.`,
    );
  }
  return updates;
};

const formatValue = (value) =>
  value instanceof Date ? value.toISOString() : value;

const describeUpdate = ({ slug, fields, previous }) => {
  const values = Object.entries(fields).map(
    ([name, value]) =>
      `${name} ${formatValue(value)}` +
      (previous[name] === null ? "" : ` (was ${formatValue(previous[name])})`),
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

const fillFields = async ({ write, languages }) => {
  const updates = await findUpdates(languages);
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
