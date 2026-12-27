import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import { createDraft, publish, remove } from "./helpers/articles.js";

useApi();

let author;
let otherAuthor;
let draft;

beforeEach(async () => {
  author = await signIn("author");
  otherAuthor = await signIn("author");
  draft = await createDraft(author);
});

const edit = (user, body) =>
  request("PUT", `/articles/${draft._id}`, { token: user.token, body });

const readDraft = async () => {
  const { body } = await request("GET", `/articles/by-id/${draft._id}`, {
    token: author.token,
  });
  return body;
};

test("an author can edit their own article", async () => {
  const { status, body } = await edit(author, { title: "New title" });

  assert.equal(status, 200);
  assert.equal(body.title, "New title");
  assert.equal((await readDraft()).title, "New title");
});

test("an author cannot edit someone else's article", async () => {
  const { status } = await edit(otherAuthor, { title: "New title" });

  assert.equal(status, 403);
  assert.equal((await readDraft()).title, draft.title);
});

test("an edit cannot change protected fields", async () => {
  const before = await readDraft();
  const protectedFields = {
    _id: "507f1f77bcf86cd799439011",
    author: otherAuthor.id,
    status: "approved",
    createdAt: "2001-01-01T00:00:00.000Z",
    updatedAt: "2001-01-01T00:00:00.000Z",
    submittedAt: "2001-01-01T00:00:00.000Z",
    reviewedAt: "2001-01-01T00:00:00.000Z",
    reviewedBy: otherAuthor.id,
    rejectionReason: "Set by the author",
  };

  const { status } = await edit(author, {
    title: "New title",
    ...protectedFields,
    $set: { status: "approved" },
  });
  assert.equal(status, 200);

  // updatedAt moves on every edit, but never to the value that was sent
  const { updatedAt, ...after } = await readDraft();
  assert.notEqual(updatedAt, protectedFields.updatedAt);
  const { updatedAt: _, ...unchanged } = before;
  assert.deepEqual(after, { ...unchanged, title: "New title" });
});

test("an edit with only protected fields is refused", async () => {
  const { status } = await edit(author, { status: "approved" });

  assert.equal(status, 400);
  assert.equal((await readDraft()).status, "draft");
});

test("only the author and admins can delete an article", async () => {
  assert.equal((await remove(undefined, draft)).status, 401);
  assert.equal((await remove(await signIn("user"), draft)).status, 403);
  assert.equal((await remove(otherAuthor, draft)).status, 403);
  assert.equal((await readDraft()).title, draft.title);

  assert.equal((await remove(author, draft)).status, 200);
  assert.equal((await remove(author, draft)).status, 404);
  const second = await createDraft(author);
  assert.equal((await remove(await signIn("admin"), second)).status, 200);
});

test("the old edit and delete paths are gone", async () => {
  const article = await publish(author, await signIn("admin"));

  for (const [method, path] of [
    ["PUT", `/articles/edit/${article._id}`],
    ["DELETE", `/articles/delete/${article._id}`],
  ]) {
    const { status } = await request(method, path, {
      token: author.token,
      body: { title: "New title" },
    });
    assert.equal(status, 404);
  }
  const { body } = await request("GET", `/articles/${article.slug}`);
  assert.equal(body.title, article.title);
});
