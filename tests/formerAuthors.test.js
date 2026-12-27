import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import mongoose from "mongoose";
import User from "../models/User.js";
import { request, signIn, useApi } from "./helpers/api.js";
import {
  createDraft,
  edit,
  publish,
  reject,
  remove,
  reviewQueue,
  submit,
} from "./helpers/articles.js";

useApi();

const FORMER_AUTHOR = { name: "Former author" };

let author;
let otherAuthor;
let admin;

beforeEach(async () => {
  author = await signIn("author");
  otherAuthor = await signIn("author");
  admin = await signIn("admin");
});

const deleteUser = (user) =>
  request("DELETE", `/users/${user.id}`, { token: admin.token });

const get = async (path, user) => {
  const { status, body } = await request("GET", path, { token: user?.token });
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};

const readStatus = async (article) => {
  const path = `/articles/by-id/${article._id}`;
  return (await request("GET", path, { token: admin.token })).status;
};

test("published articles stay, under a former author", async () => {
  const article = await publish(author, admin);
  assert.equal((await deleteUser(author)).status, 200);

  for (const user of [undefined, otherAuthor, admin]) {
    const byId = await get(`/articles/by-id/${article._id}`, user);
    const bySlug = await get(`/articles/${article.slug}`, user);
    const [listed] = (await get("/articles", user)).data;
    for (const seen of [byId, bySlug, listed]) {
      assert.equal(seen._id, article._id);
      assert.deepEqual(seen.author, FORMER_AUTHOR);
    }
  }
  const [slug] = await get("/articles/slugs");
  assert.deepEqual(slug, { _id: article._id, slug: article.slug });
});

test("everything unpublished is deleted, with changes waiting on articles", async () => {
  const article = await publish(author, admin);
  await edit(author, article, { title: "Waiting title" });
  const draft = await createDraft(author);
  const pending = await createDraft(author);
  await submit(author, pending);
  const rejected = await createDraft(author);
  await submit(author, rejected);
  await reject(admin, rejected, "Please add more details");

  await deleteUser(author);

  for (const gone of [draft, pending, rejected]) {
    assert.equal(await readStatus(gone), 404);
  }
  assert.deepEqual(await reviewQueue(admin), []);
  const live = await get(`/articles/by-id/${article._id}`, admin);
  assert.equal(live.title, article.title);
  assert.equal("pendingChanges" in live, false);
  assert.equal(live.updatedAt, article.updatedAt);
});

test("admins can still edit and delete the articles that stay", async () => {
  const article = await publish(author, admin);
  await deleteUser(author);

  assert.equal((await edit(otherAuthor, article, { title: "Mine" })).status, 403);
  assert.equal((await remove(otherAuthor, article)).status, 403);

  const { status, body } = await edit(admin, article, { title: "By admin" });
  assert.equal(status, 200);
  assert.equal(body.title, "By admin");
  assert.deepEqual(body.author, FORMER_AUTHOR);
  assert.equal((await remove(admin, article)).status, 200);
  assert.equal(await readStatus(article), 404);
});

test("articles left behind by earlier deletions are shown the same way", async () => {
  const article = await publish(author, admin);
  const pending = await createDraft(author);
  await submit(author, pending);
  // Before, deleting a user did nothing to their articles
  await User.deleteOne({ _id: author.id });

  const read = await get(`/articles/${article.slug}`);
  assert.deepEqual(read.author, FORMER_AUTHOR);
  const [queued] = await reviewQueue(admin);
  assert.equal(queued._id, pending._id);
  assert.deepEqual(queued.author, FORMER_AUTHOR);
});

test("articles of other users don't change, even if the deleted user reviewed them", async () => {
  const reviewer = await signIn("admin");
  const article = await publish(otherAuthor, reviewer);
  await edit(otherAuthor, article, { title: "Waiting title" });
  const draft = await createDraft(otherAuthor);
  const path = `/articles/by-id/${article._id}`;
  const before = await get(path, otherAuthor);

  assert.equal((await deleteUser(reviewer)).status, 200);

  assert.deepEqual(await get(path, otherAuthor), before);
  assert.equal(await readStatus(draft), 200);
});

test("deleting the user again finishes the job after a failure", async () => {
  const article = await publish(author, admin);
  await edit(author, article, { title: "Waiting title" });
  const draft = await createDraft(author);
  // The database refuses to save an article without waiting changes
  const refuse = (validator) =>
    mongoose.connection.db.command({ collMod: "articles", validator });
  await refuse({ pendingChanges: { $exists: true } });

  try {
    assert.equal((await deleteUser(author)).status, 500);
  } finally {
    await refuse({});
  }
  assert.equal((await deleteUser(author)).status, 200);

  assert.equal(await readStatus(draft), 404);
  assert.deepEqual(await reviewQueue(admin), []);
  assert.equal((await deleteUser(author)).status, 404);
});

test("deleting the user again also removes work saved during the deletion", async () => {
  const draft = await createDraft(author);
  // As if the draft was saved just after the account was deleted
  await User.deleteOne({ _id: author.id });

  assert.equal((await deleteUser(author)).status, 404);
  assert.equal(await readStatus(draft), 404);
});
