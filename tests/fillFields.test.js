import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import mongoose from "mongoose";
import { request, signIn, useApi } from "./helpers/api.js";
import { createDraft, publish } from "./helpers/articles.js";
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
    { $unset: { readingMinutes: 1 }, $set: dates },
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
  assert.deepEqual(await read(article), { ...before, readingMinutes: 2 });
  assert.equal((await read(draft)).readingMinutes, 1);

  const after = await read(article);
  assert.match(await fillFields("--write"), /Every article is up to date/);
  assert.deepEqual(await read(article), after);
});

test("unknown options are refused", async () => {
  for (const args of [["--wirte"], ["write"]]) {
    const { exitCode, output } = await runScript("fill-fields", args);
    assert.equal(exitCode, 1, output);
    assert.match(output, /Usage: pnpm fill-fields/);
  }
});
