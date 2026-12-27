import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import {
  approve,
  createDraft,
  edit,
  publish,
  reviewQueue,
  submit,
} from "./helpers/articles.js";

useApi();

const words = (count) => Array(count).fill("word").join(" ");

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

describe("lists", () => {
  test("no list returns the full text, not even of waiting changes", async () => {
    const article = await publish(author, admin, { markdown: "Live full text" });
    await edit(author, article, {
      title: "New title",
      markdown: "Waiting full text",
    });
    await submit(author, await createDraft(author, { markdown: "New full text" }));

    const lists = {
      public: await get("/articles"),
      "public, for an admin": await get("/articles?status=pending", admin),
      "a user's articles": await get(`/articles/user/${author.id}`),
      "a user's articles, for them": await get(
        `/articles/user/${author.id}`,
        author,
      ),
      "my articles": await get("/articles/my/articles", author),
      "review queue": await get("/articles/admin/pending", admin),
    };
    for (const [name, { data }] of Object.entries(lists)) {
      assert.ok(data.length > 0, name);
      assert.doesNotMatch(JSON.stringify(data), /markdown|full text/, name);
      for (const item of data) assert.equal(item.readingMinutes, 1, name);
    }

    const [mine] = lists["my articles"].data.filter(
      ({ _id }) => _id === article._id,
    );
    assert.deepEqual(mine.pendingChanges.changes, { title: "New title" });
  });

  test("changes to only the text still have a list of changes", async () => {
    const article = await publish(author, admin);
    await edit(author, article, { markdown: "Waiting full text" });

    const [item] = await reviewQueue(admin);
    assert.deepEqual(item.pendingChanges.changes, {});
    const { data } = await get("/articles/my/articles", author);
    assert.deepEqual(data[0].pendingChanges.changes, {});
  });

  test("opening an article from the queue shows everything to review", async () => {
    const article = await publish(author, admin, { markdown: "Live full text" });
    await edit(author, article, { markdown: "Waiting full text" });

    const [item] = await reviewQueue(admin);
    const opened = await read(item, admin);
    assert.equal(opened.markdown, "Live full text");
    assert.equal(opened.pendingChanges.changes.markdown, "Waiting full text");
    assert.equal(opened.pendingChanges.revision, item.revision);
    assert.equal((await read(item)).markdown, "Live full text");
  });
});

describe("reading time", () => {
  test("is 200 words per minute, rounded up", async () => {
    for (const [markdown, minutes] of [
      ["Just three words", 1],
      [words(200), 1],
      [words(201), 2],
      [`\n\n${words(200)}\n\n${words(200)}\n`, 2],
      [" ".repeat(20), 1],
    ]) {
      const draft = await createDraft(author, { markdown });
      assert.equal(draft.readingMinutes, minutes);
    }
  });

  test("follows the live text", async () => {
    const article = await publish(author, admin, { markdown: words(201) });
    await edit(admin, article, { title: "New title" });
    assert.equal((await read(article)).readingMinutes, 2);

    await edit(admin, article, { markdown: words(401) });
    assert.equal((await read(article)).readingMinutes, 3);

    await edit(author, article, { markdown: words(1000) });
    assert.equal((await read(article)).readingMinutes, 3);
    const [{ revision }] = await reviewQueue(admin);
    const { body } = await approve(admin, article, revision);
    assert.equal(body.article.readingMinutes, 5);
    assert.equal((await read(article)).readingMinutes, 5);
  });

  test("cannot be set by clients", async () => {
    const draft = await createDraft(author, { readingMinutes: 50 });
    assert.equal(draft.readingMinutes, 1);

    const { body } = await edit(author, draft, {
      title: "New title",
      readingMinutes: 50,
    });
    assert.equal(body.readingMinutes, 1);
  });
});
