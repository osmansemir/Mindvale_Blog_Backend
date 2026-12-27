import "dotenv/config"; // Must come first: the app reads env vars while loading
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Article from "../models/Article.js";
import User from "../models/User.js";
import {
  createArticleSchema,
  updateArticleSchema,
} from "../validators/articleValidators.js";
import { withReadingMinutes } from "../utils/readingTime.js";

// Reserved domain, so no real account can have it
const EMAIL = /@placeholder\.example$/;

const USERS = [
  { name: "Maya Lindqvist", email: "maya@placeholder.example", role: "author" },
  { name: "Daniel Okafor", email: "daniel@placeholder.example", role: "author" },
  { name: "Lena Fischer", email: "lena@placeholder.example", role: "author" },
  { name: "Sam Reader", email: "sam@placeholder.example", role: "user" },
  { name: "Priya Reader", email: "priya@placeholder.example", role: "user" },
];

const REASON =
  "Please add a source for the numbers in the second section, and shorten the introduction.";

// `author` is an index in USERS, `age` is in days
const ARTICLES = [
  {
    author: 0,
    age: 120,
    status: "approved",
    featured: true,
    title: "A calm guide to async JavaScript",
    slug: "calm-guide-to-async-javascript",
    tags: ["javascript", "node", "beginner"],
    description:
      "Promises, async functions and error handling, explained with small examples you can run yourself.",
    markdown: `# A calm guide to async JavaScript

Most confusion about async code goes away once you see that a **promise is just a value** you can pass around.

## Waiting for a result

\`\`\`js
const loadUser = async (id) => {
  const response = await fetch(\`/api/users/\${id}\`);
  if (!response.ok) throw new Error("Could not load the user");
  return response.json();
};
\`\`\`

## Waiting for several results

Independent work can run at the same time:

\`\`\`js
const [user, posts] = await Promise.all([loadUser(id), loadPosts(id)]);
\`\`\`

## Things to remember

1. An async function always returns a promise.
2. \`await\` only pauses the function it is in.
3. A rejected promise that nobody handles is a bug.

> If two steps do not depend on each other, do not make one wait for the other.
`,
  },
  {
    author: 0,
    age: 96,
    status: "approved",
    title: "Designing REST endpoints people can guess",
    slug: "designing-rest-endpoints",
    tags: ["api", "node", "design"],
    description:
      "Naming, status codes and error messages that let other developers use your API without asking you.",
    markdown: `# Designing REST endpoints people can guess

A good API feels obvious. These are the choices that matter most.

| Situation | Status |
|---|---|
| Created something | \`201\` |
| Invalid input | \`400\` |
| Not logged in | \`401\` |
| Not allowed | \`403\` |
| Conflicts with a newer version | \`409\` |

## Name things, not actions

Use \`GET /articles\`, not \`GET /getArticles\`. The method already says what happens.

## Explain errors

Say which field is wrong **and** what would be right.
`,
  },
  {
    author: 1,
    age: 81,
    status: "approved",
    title: "MongoDB indexes in ten minutes",
    slug: "mongodb-indexes-in-ten-minutes",
    tags: ["mongodb", "database", "performance"],
    description:
      "What an index does, when it helps, and how to tell whether your query is using one.",
    markdown: `# MongoDB indexes in ten minutes

Without an index, MongoDB reads every document to answer a query.

\`\`\`js
db.articles.createIndex({ status: 1, createdAt: -1 });
db.articles.find({ status: "approved" }).sort({ createdAt: -1 }).explain();
\`\`\`

Look for \`IXSCAN\` in the output. \`COLLSCAN\` means that the whole collection was read.

## The cost

- Every write also updates each index
- Indexes need memory
- Unused indexes only cost you
`,
  },
  {
    author: 1,
    age: 64,
    status: "approved",
    featured: true,
    title: "Three weekend walks along the coast",
    slug: "three-weekend-coast-walks",
    tags: ["travel", "outdoors"],
    description:
      "Short routes with good views, places to eat, and an easy way back by train or bus.",
    markdown: `# Three weekend walks along the coast

You do not need a long holiday to get some sea air.

![Waves on a rocky shore](https://placehold.co/1200x600?text=Coast)

## 1. The harbour loop

Flat, paved and about **6 km**. Start early to have the pier to yourself.

## 2. The cliff path

Steeper, with the best view at the halfway point.

## 3. The long beach

Check the tide before you go.

---

*Pack water, a hat and a warm layer.*
`,
  },
  {
    author: 2,
    age: 47,
    status: "approved",
    title: "Weeknight pasta with lemon & herbs",
    slug: "weeknight-lemon-pasta",
    tags: ["food & drink", "recipes"],
    description:
      "A bright, quick pasta made with pantry ingredients. Ready in about twenty minutes.",
    markdown: `# Weeknight pasta with lemon & herbs

**Serves 2 · 20 minutes**

## Ingredients

- 200 g spaghetti
- 1 lemon
- 40 g hard cheese
- A handful of parsley and basil

## Method

1. Cook the pasta in salted water and keep a cup of it.
2. Mix the lemon juice, zest and cheese.
3. Toss everything with a splash of the water until creamy.
`,
  },
  {
    author: 2,
    age: 33,
    status: "approved",
    title: "Überraschend einfach: ¿cómo escribir para todos? 🌍",
    slug: "writing-for-everyone",
    tags: ["writing", "i18n"],
    description:
      "Accents, emoji and right-to-left text: a post for checking that every script displays correctly.",
    markdown: `# Writing for everyone 🌍

A page for checking how different scripts look.

- German: *Grüße aus Köln*
- Spanish: *¡Qué día tan bonito!*
- Turkish: *Işık ve gölge*
- Arabic: مرحبا بالعالم
- Japanese: こんにちは世界
- Emoji: 🎉 👩‍💻 🚀
`,
  },
  {
    author: 0,
    age: 21,
    status: "approved",
    title: "A post without any tags",
    slug: "post-without-tags",
    tags: [],
    description: "Short on purpose, to see how the smallest article looks.",
    markdown: "Just one short paragraph, with no headings and no tags.",
  },
  {
    author: 1,
    age: 14,
    status: "approved",
    title:
      "Everything I learned from moving a small side project to a new server, including the parts that went wrong and what I would do differently next time",
    slug: "lessons-from-moving-a-side-project",
    tags: [
      "devops",
      "hosting",
      "linux",
      "backups",
      "monitoring",
      "dns",
      "docker",
      "security",
      "cost",
      "lessons",
    ],
    description:
      "A long read with a long title and the maximum of ten tags, useful for checking how the layout copes. It covers planning the move, testing backups before relying on them, lowering DNS lifetimes in advance, and watching the logs for a week afterwards.",
    markdown: `# Moving a side project

${[
  "Planning",
  "Backups",
  "The new server",
  "Changing DNS",
  "Watching the logs",
  "What went wrong",
  "Next time",
]
  .map(
    (heading) =>
      `## ${heading}\n\n${"This paragraph is placeholder text that makes the article long enough to scroll. ".repeat(6).trim()}`,
  )
  .join("\n\n")}
`,
  },
  // Approved, with changes waiting for review
  {
    author: 0,
    age: 40,
    status: "approved",
    title: "Choosing a colour palette",
    slug: "choosing-a-colour-palette",
    tags: ["design", "css"],
    description: "Start with one colour and build the rest around contrast.",
    markdown:
      "# Choosing a colour palette\n\nPick one main colour, then a neutral range, then one accent.",
    changes: {
      title: "Choosing an accessible colour palette",
      slug: "choosing-an-accessible-colour-palette",
      tags: ["design", "css", "accessibility"],
    },
  },
  {
    author: 2,
    age: 28,
    status: "approved",
    title: "How to brew better coffee at home",
    slug: "better-coffee-at-home",
    tags: ["food & drink", "how-to"],
    description: "Fresh beans, the right grind and a cheap kitchen scale.",
    markdown:
      "# Better coffee at home\n\nUse 60 g of coffee per litre of water, and grind just before brewing.",
    changes: {
      markdown:
        "# Better coffee at home\n\nUse 60 g of coffee per litre of water, and grind just before brewing.\n\n## Water\n\nLet it cool for half a minute after boiling.",
    },
  },
  // Approved, with changes that were rejected
  {
    author: 1,
    age: 55,
    status: "approved",
    title: "Reading more books this year",
    slug: "reading-more-books",
    tags: ["books", "habits"],
    description: "Small habits that work better than big resolutions.",
    markdown:
      "# Reading more books\n\nKeep a book where you usually reach for your phone.",
    changes: { title: "Read 100 books this year with one simple trick" },
    changesRejected: true,
  },
  // Waiting for their first review
  {
    author: 0,
    age: 3,
    status: "pending",
    title: "Testing APIs with curl",
    slug: "testing-apis-with-curl",
    tags: ["api", "testing"],
    description: "The handful of options you need to test any HTTP API.",
    markdown:
      "# Testing APIs with curl\n\n```sh\ncurl -i https://example.com\n```\n\nThe `-i` option also shows the response headers.",
  },
  {
    author: 2,
    age: 1,
    status: "pending",
    title: "Growing herbs on a windowsill",
    slug: "growing-herbs-on-a-windowsill",
    tags: ["garden", "how-to"],
    description: "Basil, mint and chives need less space than you think.",
    markdown:
      "# Growing herbs on a windowsill\n\nMost herbs want six hours of light and soil that drains well.",
  },
  // Rejected
  {
    author: 1,
    age: 10,
    status: "rejected",
    title: "Why every website should be faster",
    slug: "why-every-website-should-be-faster",
    tags: ["performance", "web"],
    description: "An opinion piece about page speed that still needs sources.",
    markdown:
      "# Why every website should be faster\n\nMost pages load far more than they need.",
  },
  {
    author: 2,
    age: 7,
    status: "rejected",
    title: "My favourite kitchen tools",
    slug: "my-favourite-kitchen-tools",
    tags: ["food & drink"],
    description: "Five tools I use every day and three I regret buying.",
    markdown:
      "# My favourite kitchen tools\n\nA sharp knife does more than any gadget.",
  },
  // Drafts
  {
    author: 0,
    age: 5,
    status: "draft",
    title: "Notes on error handling",
    slug: "notes-on-error-handling",
    tags: ["node"],
    description: "Unfinished notes for a longer post about error handling.",
    markdown: "# Notes on error handling\n\n- [ ] Add examples\n- [ ] Mention retries",
  },
  {
    author: 1,
    age: 2,
    status: "draft",
    title: "Packing list for a city trip",
    slug: "packing-list-for-a-city-trip",
    tags: ["travel"],
    description: "A first draft of what to bring for three days away.",
    markdown: "# Packing list\n\nComfortable shoes come first.",
  },
  {
    author: 2,
    age: 0,
    status: "draft",
    title: "Untitled soup recipe",
    slug: "untitled-soup-recipe",
    tags: [],
    description: "Working title. The amounts still need testing.",
    markdown: "# Soup\n\nTODO: test the amounts.",
  },
];

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

const findPlaceholderUsers = () => User.find({ email: EMAIL });

const buildArticle = (item, users, reviewer) => {
  const { author, age, status, changes, changesRejected, ...fields } = item;
  const createdAt = daysAgo(age + 2);
  const submittedAt = status === "draft" ? null : daysAgo(age + 1);
  const isReviewed = status === "approved" || status === "rejected";
  const reviewedAt = isReviewed ? daysAgo(age) : null;

  return {
    ...withReadingMinutes(createArticleSchema.parse(fields)),
    author: users[author]._id,
    status,
    submittedAt,
    publishedAt: status === "approved" ? reviewedAt : null,
    reviewedAt,
    reviewedBy: isReviewed ? reviewer._id : null,
    rejectionReason: status === "rejected" ? REASON : null,
    createdAt,
    updatedAt: reviewedAt ?? submittedAt ?? createdAt,
    ...(changes && {
      pendingChanges: {
        changes: updateArticleSchema.parse(changes),
        revision: randomUUID(),
        submittedAt: daysAgo(1),
        ...(changesRejected && {
          status: "rejected",
          rejectionReason: REASON,
          reviewedAt: new Date(),
          reviewedBy: reviewer._id,
        }),
      },
    }),
  };
};

const add = async () => {
  if ((await findPlaceholderUsers()).length > 0) {
    throw new Error("The placeholders are already there. Remove them first.");
  }
  const reviewer = await User.findOne({ role: "admin" }).sort({ createdAt: 1 });
  if (!reviewer) {
    throw new Error("An admin is needed as the reviewer. See pnpm make-admin.");
  }
  const slugs = ARTICLES.map(({ slug }) => slug);
  const taken = await Article.findOne({ slug: { $in: slugs } });
  if (taken) {
    throw new Error(`An article already uses the slug "${taken.slug}".`);
  }

  const password = randomBytes(12).toString("hex");
  const users = await User.create(
    USERS.map((user) => ({ ...user, password })),
  );
  // Keep the dates above instead of setting them all to now
  await Article.insertMany(
    ARTICLES.map((item) => buildArticle(item, users, reviewer)),
    { timestamps: false },
  );

  console.log(`Added ${USERS.length} users and ${ARTICLES.length} articles.`);
  console.log(`They can all log in with the password ${password}`);
  for (const { email, role } of USERS) console.log(`  ${email} (${role})`);
};

const remove = async () => {
  const users = await findPlaceholderUsers();
  const { deletedCount } = await Article.deleteMany({
    author: { $in: users.map(({ _id }) => _id) },
  });
  await User.deleteMany({ email: EMAIL });
  console.log(`Removed ${users.length} users and ${deletedCount} articles.`);
};

const run = { add, remove }[process.argv[2]];

if (!run || process.argv.length > 3) {
  console.error("Usage: pnpm placeholders <add|remove>");
  process.exit(1);
}

await connectDB();

try {
  const { name, host, port } = mongoose.connection;
  console.log(`Database: ${name} on ${host}:${port}`);
  await run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
