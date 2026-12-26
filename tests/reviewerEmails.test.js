import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import {
  approve,
  createDraft,
  publish,
  reject,
  submit,
} from "./helpers/articles.js";

useApi();

let author;
let admin;

beforeEach(async () => {
  author = await signIn("author");
  admin = await signIn("admin");
});

const get = async (user, path) => {
  const { status, body } = await request("GET", path, { token: user?.token });
  assert.equal(status, 200);
  return body;
};

const readMyReviewer = async (user) =>
  (await get(user, "/articles/my/articles")).data[0].reviewedBy;

test("authors see who reviewed their article but not the reviewer's email", async () => {
  await publish(author, admin);

  assert.deepEqual(await readMyReviewer(author), {
    _id: admin.id,
    name: "Test admin",
  });
});

test("admins see the reviewer's email on their own articles", async () => {
  const reviewer = await signIn("admin");
  await publish(admin, reviewer);

  assert.deepEqual(await readMyReviewer(admin), {
    _id: reviewer.id,
    name: "Test admin",
    email: reviewer.email,
  });
});

test("admins get the reviewer's email back when they review", async () => {
  const reviews = [
    (draft) => approve(admin, draft),
    (draft) => reject(admin, draft, "Needs more detail"),
  ];
  for (const review of reviews) {
    const draft = await createDraft(author);
    await submit(author, draft);

    const { status, body } = await review(draft);
    assert.equal(status, 200);
    assert.equal(body.article.reviewedBy.email, admin.email);
  }
});

test("no other response shows non-admins the reviewer's email", async () => {
  const article = await publish(author, admin);
  const rejected = await createDraft(author);
  await submit(author, rejected);
  await reject(admin, rejected, "Needs more detail");

  const responses = [];
  for (const user of [undefined, await signIn("user"), author]) {
    responses.push(
      await get(user, "/articles"),
      await get(user, `/articles/user/${author.id}`),
      await get(user, `/articles/${article.slug}`),
      await get(user, `/articles/by-id/${article._id}`),
    );
  }
  for (const response of [
    await request("PUT", `/articles/edit/${rejected._id}`, {
      token: author.token,
      body: { title: "A better title" },
    }),
    await submit(author, rejected),
  ]) {
    assert.equal(response.status, 200);
    responses.push(response.body);
  }

  for (const body of responses) {
    const json = JSON.stringify(body);
    assert.ok(json.includes(admin.id), "the response has a reviewed article");
    assert.equal(json.includes(admin.email), false);
  }
});
