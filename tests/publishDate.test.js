import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import {
  approve,
  createDraft,
  edit,
  publish,
  reject,
  reviewQueue,
  submit,
} from "./helpers/articles.js";

useApi();

let author;
let admin;

beforeEach(async () => {
  author = await signIn("author");
  admin = await signIn("admin");
});

const get = async (path, user) => {
  const { status, body } = await request("GET", path, { token: user?.token });
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};

const read = (article, user) => get(`/articles/by-id/${article._id}`, user);

const listIds = async (path, user) =>
  (await get(path, user)).data.map(({ _id }) => _id);

describe("the publish date", () => {
  test("is set by the first approval, and empty until then", async () => {
    const draft = await createDraft(author);
    assert.equal(draft.publishedAt, null);
    await submit(author, draft);
    await reject(admin, draft, "Please add more details");
    assert.equal((await read(draft, author)).publishedAt, null);

    await submit(author, draft);
    const before = new Date().toISOString();
    const { body } = await approve(admin, draft);
    assert.ok(body.article.publishedAt >= before);
    assert.equal((await read(draft)).publishedAt, body.article.publishedAt);
  });

  test("is not changed by edits or approved changes", async () => {
    const article = await publish(author, admin);
    assert.ok(article.publishedAt);

    await edit(admin, article, { title: "By an admin" });
    await edit(author, article, { title: "By the author" });
    const [{ revision }] = await reviewQueue(admin);
    await approve(admin, article, revision);

    const live = await read(article);
    assert.equal(live.title, "By the author");
    assert.equal(live.publishedAt, article.publishedAt);
    assert.ok(live.reviewedAt > article.reviewedAt);
  });

  test("cannot be set by clients", async () => {
    const publishedAt = "2001-01-01T00:00:00.000Z";
    const draft = await createDraft(author, { publishedAt });
    assert.equal(draft.publishedAt, null);

    const article = await publish(author, admin);
    for (const user of [author, admin]) {
      await edit(user, article, { title: "New title", publishedAt });
    }
    assert.equal((await read(article)).publishedAt, article.publishedAt);
  });
});

describe("lists", () => {
  let publishedLast;
  let publishedFirst;

  beforeEach(async () => {
    publishedLast = await createDraft(author);
    publishedFirst = await publish(author, admin);
    await submit(author, publishedLast);
    await approve(admin, publishedLast);
  });

  test("public lists start with the most recently published", async () => {
    const newestFirst = [publishedLast._id, publishedFirst._id];

    for (const path of ["/articles", `/articles/user/${author.id}`]) {
      assert.deepEqual(await listIds(path), newestFirst, path);
      assert.deepEqual(
        await listIds(`${path}?order=asc`),
        newestFirst.toReversed(),
        path,
      );
    }
    assert.deepEqual(
      await listIds("/articles?sortBy=createdAt"),
      newestFirst.toReversed(),
    );
  });

  test("the date filters use the publish date", async () => {
    const { publishedAt } = await read(publishedLast);

    assert.deepEqual(await listIds(`/articles?startDate=${publishedAt}`), [
      publishedLast._id,
    ]);
    const { publishedAt: first } = await read(publishedFirst);
    assert.deepEqual(await listIds(`/articles?endDate=${first}`), [
      publishedFirst._id,
    ]);
  });

  test("an author's own lists keep the newest draft first", async () => {
    const draft = await createDraft(author);
    const ids = [draft._id, publishedFirst._id, publishedLast._id];

    assert.deepEqual(await listIds("/articles/my/articles", author), ids);
    assert.deepEqual(
      await listIds(`/articles/user/${author.id}`, author),
      ids,
    );
  });

  test("admins find unpublished articles by creation date", async () => {
    const older = await createDraft(author);
    const newer = await createDraft(author);

    assert.deepEqual(await listIds("/articles?status=draft", admin), [
      newer._id,
      older._id,
    ]);
    assert.deepEqual(
      await listIds(
        `/articles?status=draft&startDate=${newer.createdAt}`,
        admin,
      ),
      [newer._id],
    );
  });
});
