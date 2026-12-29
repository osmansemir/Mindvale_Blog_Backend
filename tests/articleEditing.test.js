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

test("only admins can feature an article", async () => {
  const byAuthor = await edit(author, { featured: true });
  assert.equal(byAuthor.status, 400); // Nothing else to change
  const withTitle = await edit(author, { featured: true, title: "New title" });
  assert.equal(withTitle.status, 200);
  assert.equal(withTitle.body.featured, false);

  const byAdmin = await edit(await signIn("admin"), { featured: true });
  assert.equal(byAdmin.status, 200);
  assert.equal((await readDraft()).featured, true);
});

test("an author cannot feature their published article through a change", async () => {
  const admin = await signIn("admin");
  const article = await publish(author, admin);

  const { status, body } = await request("PUT", `/articles/${article._id}`, {
    token: author.token,
    body: { featured: true, title: "Waiting title" },
  });
  assert.equal(status, 202);
  assert.deepEqual(body.pendingChanges.changes, { title: "Waiting title" });
});

test("an author can delete their unpublished articles but not a published one", async () => {
  const admin = await signIn("admin");
  const article = await publish(author, admin);

  const { status, body } = await remove(author, article);
  assert.equal(status, 403);
  assert.equal(body.message, "Only an admin can delete a published article");
  const { status: readStatus } = await request("GET", `/articles/${article.slug}`);
  assert.equal(readStatus, 200);

  assert.equal((await remove(admin, article)).status, 200);
  assert.equal((await remove(author, draft)).status, 200);
});

test("slugs that would hide other paths are refused", async () => {
  for (const slug of ["slugs", "tags"]) {
    const created = await request("POST", "/articles", {
      token: author.token,
      body: {
        title: "Reserved",
        slug,
        description: "A description that is long enough",
        markdown: "# Some markdown content",
      },
    });
    assert.equal(created.status, 400, slug);
    assert.equal(created.body.errors[0].message, `The slug "${slug}" is reserved`);

    assert.equal((await edit(author, { slug })).status, 400, slug);
  }
  assert.equal((await readDraft()).slug, draft.slug);
});
