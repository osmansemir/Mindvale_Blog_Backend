import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import mongoose from "mongoose";
import { request, signIn, useApi } from "./helpers/api.js";
import {
  approve,
  createDraft,
  edit,
  publish,
  reviewQueue,
} from "./helpers/articles.js";
import { runScript } from "./helpers/command.js";

useApi();

let author;
let admin;

beforeEach(async () => {
  author = await signIn("author");
  admin = await signIn("admin");
});

const fillFields = async (...args) => {
  const { exitCode, output } = await runScript("fill-fields", args);
  assert.equal(exitCode, 0, output);
  return output;
};

const read = async ({ _id }) => {
  const { body } = await request("GET", `/articles/by-id/${_id}`, {
    token: admin.token,
  });
  return body;
};

// The API can't make articles as they were before these fields existed
const makeOld = ({ _id }, dates = {}) =>
  mongoose.connection.collection("articles").updateOne(
    { _id: new mongoose.Types.ObjectId(_id) },
    { $unset: { readingMinutes: 1, publishedAt: 1, language: 1 }, $set: dates },
  );

test("missing reading times are shown first and only written when told to", async () => {
  const article = await publish(author, admin, {
    markdown: "word ".repeat(201),
  });
  const draft = await createDraft(author);
  await makeOld(article);
  await makeOld(draft);
  const before = await read(article);

  const preview = await fillFields();
  assert.match(preview, new RegExp(`${article.slug}: .*readingMinutes 2`));
  assert.match(preview, new RegExp(`${draft.slug}: .*readingMinutes 1`));
  assert.match(preview, /Nothing was changed/);
  assert.deepEqual(await read(article), before);

  assert.match(await fillFields("--write"), /Updated 2 articles/);
  // Everything else stays as it is, including updatedAt
  assert.deepEqual(await read(article), {
    ...before,
    readingMinutes: 2,
    publishedAt: before.reviewedAt,
  });
  assert.equal((await read(draft)).readingMinutes, 1);

  const after = await read(article);
  assert.match(await fillFields("--write"), /Every article is up to date/);
  assert.deepEqual(await read(article), after);
});

test("only approved articles get a publish date, from their review or creation", async () => {
  const reviewed = await publish(author, admin);
  const notReviewed = await publish(author, admin);
  const published = await publish(author, admin);
  const draft = await createDraft(author);
  const reviewedAt = new Date("2024-05-06T07:08:09.000Z");
  const createdAt = new Date("2023-04-05T06:07:08.000Z");
  await makeOld(reviewed, { reviewedAt, createdAt });
  await makeOld(notReviewed, { reviewedAt: null, createdAt });
  await makeOld(draft, { createdAt });

  const preview = await fillFields();
  assert.match(preview, new RegExp(`${reviewed.slug}: .*publishedAt 2024-05-06`));
  await fillFields("--write");

  const dateOf = async (article) => (await read(article)).publishedAt;
  assert.equal(await dateOf(reviewed), reviewedAt.toISOString());
  assert.equal(await dateOf(notReviewed), createdAt.toISOString());
  assert.equal(await dateOf(published), published.publishedAt);
  assert.equal(await dateOf(draft), null);
});

test("approving changes before the command runs keeps the original date", async () => {
  const article = await publish(author, admin);
  const reviewedAt = new Date("2024-05-06T07:08:09.000Z");
  await makeOld(article, { reviewedAt });

  await edit(author, article, { title: "New title" });
  const [{ revision }] = await reviewQueue(admin);
  assert.equal((await approve(admin, article, revision)).status, 200);
  await fillFields("--write");

  const { title, publishedAt } = await read(article);
  assert.equal(title, "New title");
  assert.equal(publishedAt, reviewedAt.toISOString());
});

test("existing articles become English, except those named with another language", async () => {
  const [english, german, austrian, turkish] = [
    await publish(author, admin),
    await publish(author, admin),
    await createDraft(author),
    await publish(author, admin, { language: "tr" }),
  ];
  for (const article of [english, german, austrian]) await makeOld(article);

  const args = ["--language", `de=${german.slug},${austrian.slug}`];
  const preview = await fillFields(...args);
  assert.match(preview, new RegExp(`${english.slug}: .*language en`));
  assert.match(preview, new RegExp(`${german.slug}: .*language de`));
  await fillFields(...args, "--write");
  assert.match(await fillFields(...args, "--write"), /up to date/);
  assert.match(await fillFields("--write"), /up to date/);

  const languages = await Promise.all(
    [english, german, austrian, turkish].map(read),
  );
  assert.deepEqual(
    languages.map(({ language }) => language),
    ["en", "de", "de", "tr"],
  );
});

test("naming an article also corrects a language it already has", async () => {
  const article = await publish(author, admin);
  const args = ["--language", `de=${article.slug}`];

  assert.match(
    await fillFields(...args),
    new RegExp(`${article.slug}: language de \\(was en\\)`),
  );
  await fillFields(...args, "--write");
  assert.equal((await read(article)).language, "de");
});

test("a mistake in the languages changes nothing", async () => {
  const article = await publish(author, admin);
  await makeOld(article);

  for (const [languages, message] of [
    [[`german=${article.slug}`], /two lowercase letters/],
    [[article.slug], /Usage: pnpm fill-fields/],
    [["de="], /Usage: pnpm fill-fields/],
    [[`de=${article.slug},no-such-article`], /No article .*no-such-article/],
    [[`de=${article.slug}`, `tr=${article.slug}`], /more than one language/],
  ]) {
    const args = languages.flatMap((value) => ["--language", value]);
    const { exitCode, output } = await runScript("fill-fields", [
      "--write",
      ...args,
    ]);
    assert.equal(exitCode, 1, output);
    assert.match(output, message);
  }
  assert.match(await fillFields(), /1 articles would be updated/);
});

test("unknown options are refused", async () => {
  for (const args of [["--wirte"], ["write"]]) {
    const { exitCode, output } = await runScript("fill-fields", args);
    assert.equal(exitCode, 1, output);
    assert.match(output, /Usage: pnpm fill-fields/);
  }
});
