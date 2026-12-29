import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { get, request, signIn, useApi } from "./helpers/api.js";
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

const REASON = "Please add more details";
const SECRET = "Unreviewed secret title";

let author;
let otherAuthor;
let admin;
let article;

beforeEach(async () => {
  author = await signIn("author");
  otherAuthor = await signIn("author");
  admin = await signIn("admin");
  article = await publish(author, admin, {
    title: "Original title",
    slug: "original-slug",
    tags: ["original"],
  });
});

const read = (user) => get(`/articles/by-id/${article._id}`, user);

const rejectLatest = async () => {
  const [item] = await reviewQueue(admin);
  return reject(admin, article, REASON, item.revision);
};

const withdraw = (user) =>
  request("DELETE", `/articles/${article._id}/pending-changes`, {
    token: user?.token,
  });

const approveLatest = async () => {
  const [item] = await reviewQueue(admin);
  return approve(admin, article, item.revision);
};

describe("editing an approved article", () => {
  test("the author is told the changes are waiting, next to the live version", async () => {
    const { status, body } = await edit(author, article, { title: SECRET });

    assert.equal(status, 202);
    assert.equal(body.title, "Original title");
    assert.equal(body.status, "approved");
    assert.equal(body.pendingChanges.status, "pending");
    assert.deepEqual(body.pendingChanges.changes, { title: SECRET });
  });

  test("the public keeps seeing the original everywhere", async () => {
    const paths = [
      "/articles",
      "/articles/slugs",
      "/articles/tags",
      `/articles/user/${author.id}`,
      "/articles/original-slug",
      `/articles/by-id/${article._id}`,
    ];
    const readAll = (user) => Promise.all(paths.map((path) => get(path, user)));
    const before = await readAll();

    await edit(author, article, {
      title: SECRET,
      slug: "secret-slug",
      tags: ["secret"],
    });

    assert.deepEqual(await readAll(), before);
    assert.deepEqual(await readAll(otherAuthor), before);
    const { status } = await request("GET", "/articles/secret-slug");
    assert.equal(status, 404);
  });

  test("list order does not hint at waiting changes", async () => {
    const second = await publish(author, admin);
    await edit(author, article, { title: "Zebra" });
    await edit(author, second, { title: "Aardvark" });

    const ids = async (order) => {
      const query = `sortBy=pendingChanges.changes.title&order=${order}`;
      const { data } = await get(`/articles?${query}`);
      return data.map(({ _id }) => _id);
    };
    // Sorted by creation date, as if sortBy had not been sent
    assert.deepEqual(await ids("asc"), [article._id, second._id]);
    assert.deepEqual(await ids("desc"), [second._id, article._id]);
  });

  test("the author and admins can read the waiting changes", async () => {
    await edit(author, article, { title: SECRET });

    const list = `/articles/user/${author.id}`;
    for (const seen of [
      await read(author),
      await read(admin),
      await get("/articles/original-slug", author),
      (await get("/articles/my/articles", author)).data[0],
      (await get(list, author)).data[0],
      (await get(list, admin)).data[0],
    ]) {
      assert.equal(seen.title, "Original title");
      assert.deepEqual(seen.pendingChanges.changes, { title: SECRET });
    }
  });

  test("editing again updates the same set of changes", async () => {
    await edit(author, article, { title: "First try", tags: ["new"] });
    await edit(author, article, { title: "Second try" });

    assert.equal((await reviewQueue(admin)).length, 1);
    assert.deepEqual((await read(author)).pendingChanges.changes, {
      title: "Second try",
      tags: ["new"],
    });
  });

  test("only fields that differ from the live version wait", async () => {
    const { title, slug, description, markdown, tags, featured } = article;
    const form = { title, slug, description, markdown, tags, featured };

    await edit(author, article, { ...form, title: SECRET });
    assert.deepEqual((await read(author)).pendingChanges.changes, {
      title: SECRET,
    });

    const undone = await edit(author, article, form);
    assert.equal(undone.status, 200);
    assert.equal("pendingChanges" in undone.body, false);
    assert.deepEqual(await reviewQueue(admin), []);
  });

  test("protected fields never wait", async () => {
    await edit(author, article, {
      title: SECRET,
      author: otherAuthor.id,
      status: "draft",
      reviewedBy: otherAuthor.id,
      pendingChanges: { changes: { status: "draft" } },
      $set: { status: "draft" },
    });
    assert.deepEqual((await read(author)).pendingChanges.changes, {
      title: SECRET,
    });

    const { body } = await approveLatest();
    assert.equal(body.article.status, "approved");
    assert.equal(body.article.author._id, author.id);
  });

  test("an admin's edit goes live immediately", async () => {
    const { status, body } = await edit(admin, article, { title: "By admin" });

    assert.equal(status, 200);
    assert.equal(body.title, "By admin");
    assert.equal((await read()).title, "By admin");
    assert.deepEqual(await reviewQueue(admin), []);
  });
});

describe("the review queue", () => {
  test("tells changes apart from new articles, with current and proposed values", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);
    await edit(author, article, { title: SECRET });

    const queue = await reviewQueue(admin, "?order=asc");
    assert.deepEqual(
      queue.map(({ _id, reviewType }) => [_id, reviewType]),
      [
        [draft._id, "new"],
        [article._id, "changes"],
      ],
    );
    assert.equal(queue[1].title, "Original title");
    assert.deepEqual(queue[1].pendingChanges.changes, { title: SECRET });
    assert.equal(queue[1].author.email, author.email);
  });

  test("counts and pages through both kinds together", async () => {
    await submit(author, await createDraft(author));
    await edit(author, article, { title: SECRET });

    const pages = [1, 2].map((page) =>
      get(`/articles/admin/pending?limit=1&order=asc&page=${page}`, admin),
    );
    const [first, second] = await Promise.all(pages);
    assert.equal(first.pagination.totalItems, 2);
    assert.equal(first.data[0].reviewType, "new");
    assert.equal(second.data[0].reviewType, "changes");
  });
});

describe("approving waiting changes", () => {
  test("applies them, empties the queue and records the review", async () => {
    const reviewer = await signIn("admin");
    await edit(author, article, { title: "New title", slug: "new-slug" });

    const [{ revision }] = await reviewQueue(reviewer);
    const { status, body } = await approve(reviewer, article, revision);
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.article.reviewedBy._id, reviewer.id);
    assert.ok(body.article.reviewedAt > article.reviewedAt);

    const live = await get("/articles/new-slug");
    assert.equal(live.title, "New title");
    assert.deepEqual(live.tags, ["original"]);
    assert.equal("pendingChanges" in (await read(author)), false);
    assert.deepEqual(await reviewQueue(admin), []);
  });

  test("keeps other updates made in the meantime", async () => {
    await edit(author, article, { title: "New title" });
    await edit(admin, article, { tags: ["by-admin"] });

    assert.equal((await approveLatest()).status, 200);
    const live = await read();
    assert.equal(live.title, "New title");
    assert.deepEqual(live.tags, ["by-admin"]);
  });

  test("fails without changing anything when the new slug is taken", async () => {
    await edit(author, article, { title: "New title", slug: "taken-slug" });
    await createDraft(otherAuthor, { slug: "taken-slug" });
    const before = await read(author);

    const { status, body } = await approveLatest();
    assert.equal(status, 409);
    assert.match(body.message, /slug "taken-slug"/);
    assert.deepEqual(await read(author), before);
    assert.equal((await reviewQueue(admin)).length, 1);
  });

  test("is refused when the author has edited since the admin looked", async () => {
    await edit(author, article, { title: "Reviewed title" });
    const [{ revision }] = await reviewQueue(admin);
    await edit(author, article, { title: SECRET });
    const before = await read(author);

    const { status, body } = await approve(admin, article, revision);
    assert.equal(status, 409);
    assert.match(body.message, /edited or reviewed after you opened it/);
    assert.deepEqual(await read(author), before);
    assert.equal((await read()).title, "Original title");
  });

  test("needs the revision that was reviewed", async () => {
    await edit(author, article, { title: SECRET });

    assert.equal((await approve(admin, article)).status, 400);
    assert.equal((await read()).title, "Original title");
  });

  test("is only for admins", async () => {
    await edit(author, article, { title: SECRET });
    const { revision } = (await read(author)).pendingChanges;

    assert.equal((await approve(author, article, revision)).status, 403);
    assert.equal((await approve(otherAuthor, article, revision)).status, 403);
    assert.equal((await read()).title, "Original title");
  });

  test("is refused when nothing is waiting", async () => {
    assert.equal((await approve(admin, article, "any")).status, 400);
  });
});

describe("rejecting waiting changes", () => {
  test("leaves the live article as it was and empties the queue", async () => {
    await edit(author, article, { title: SECRET });
    const before = await read();

    const { status, body } = await rejectLatest();
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.article.status, "approved");
    assert.deepEqual(await read(), before);
    assert.deepEqual(await reviewQueue(admin), []);
  });

  test("shows the author the changes, the reason and who rejected them", async () => {
    await edit(author, article, { title: SECRET });
    await rejectLatest();

    const [mine] = (await get("/articles/my/articles", author)).data;
    for (const seen of [mine, await read(author)]) {
      const { pendingChanges } = seen;
      assert.equal(pendingChanges.status, "rejected");
      assert.equal(pendingChanges.rejectionReason, REASON);
      assert.deepEqual(pendingChanges.changes, { title: SECRET });
      assert.deepEqual(pendingChanges.reviewedBy, {
        _id: admin.id,
        name: "Test admin",
      });
    }
    assert.equal("pendingChanges" in (await read()), false);
    assert.equal("pendingChanges" in (await read(otherAuthor)), false);
  });

  test("shows admins the reviewer's email", async () => {
    await edit(author, article, { title: SECRET });

    const { body } = await rejectLatest();
    for (const seen of [body.article, await read(admin)]) {
      assert.equal(seen.pendingChanges.reviewedBy.email, admin.email);
    }
  });

  test("needs a valid reason", async () => {
    await edit(author, article, { title: SECRET });
    const [{ revision }] = await reviewQueue(admin);

    for (const reason of [undefined, "Too short"]) {
      const { status } = await reject(admin, article, reason, revision);
      assert.equal(status, 400);
    }
    assert.equal((await reviewQueue(admin)).length, 1);
  });

  test("is refused without the latest revision", async () => {
    await edit(author, article, { title: "Reviewed title" });
    const [{ revision }] = await reviewQueue(admin);
    await edit(author, article, { title: SECRET });

    assert.equal((await reject(admin, article, REASON)).status, 400);
    const outdated = await reject(admin, article, REASON, revision);
    assert.equal(outdated.status, 409);
    assert.equal((await read(author)).pendingChanges.status, "pending");
  });

  test("is only for admins", async () => {
    await edit(author, article, { title: SECRET });
    const { revision } = (await read(author)).pendingChanges;

    const { status } = await reject(otherAuthor, article, REASON, revision);
    assert.equal(status, 403);
  });

  test("cannot be repeated or followed by an approval", async () => {
    await edit(author, article, { title: SECRET });
    const [{ revision }] = await reviewQueue(admin);
    await reject(admin, article, REASON, revision);

    assert.equal((await reject(admin, article, REASON, revision)).status, 400);
    assert.equal((await approve(admin, article, revision)).status, 400);
    assert.equal((await read()).title, "Original title");
  });

  test("editing again queues the revised changes and clears the reason", async () => {
    await edit(author, article, { title: "First try", tags: ["new"] });
    await rejectLatest();

    const { status, body } = await edit(author, article, {
      title: "Second try",
    });
    assert.equal(status, 202);
    assert.equal(body.pendingChanges.status, "pending");
    assert.equal("rejectionReason" in body.pendingChanges, false);
    assert.equal("reviewedBy" in body.pendingChanges, false);

    const [item] = await reviewQueue(admin);
    assert.deepEqual(item.pendingChanges.changes, {
      title: "Second try",
      tags: ["new"],
    });
  });
});

describe("withdrawing waiting changes", () => {
  test("discards them and empties the queue", async () => {
    const before = await read(author);
    await edit(author, article, { title: SECRET });

    const { status, body } = await withdraw(author);
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal("pendingChanges" in body.article, false);
    assert.deepEqual(await read(author), before);
    assert.deepEqual(await reviewQueue(admin), []);
  });

  test("is only for the article's author", async () => {
    await edit(author, article, { title: SECRET });

    assert.equal((await withdraw(undefined)).status, 401);
    assert.equal((await withdraw(otherAuthor)).status, 403);
    assert.equal((await withdraw(admin)).status, 403);
    assert.equal((await reviewQueue(admin)).length, 1);
  });

  test("is refused when nothing is waiting", async () => {
    const nothing = await withdraw(author);
    assert.equal(nothing.status, 400);
    assert.match(nothing.body.message, /No changes are waiting for review/);

    await edit(author, article, { title: SECRET });
    await rejectLatest();
    assert.equal((await withdraw(author)).status, 400);
  });
});

describe("an admin's edit while changes are waiting", () => {
  test("refuses a review of the changes as they were before", async () => {
    await edit(author, article, { title: "Author's title", tags: ["new"] });
    const [before] = await reviewQueue(admin);

    const adminEdit = await edit(admin, article, { title: "Admin's title" });
    assert.equal(adminEdit.status, 200);

    const outdated = await approve(admin, article, before.revision);
    assert.equal(outdated.status, 409);
    assert.equal((await read()).title, "Admin's title");

    // Still waiting, under a new revision, for a review that sees the edit
    const [after] = await reviewQueue(admin);
    assert.notEqual(after.revision, before.revision);
    assert.deepEqual((await read(author)).pendingChanges.changes, {
      title: "Author's title",
      tags: ["new"],
    });
  });

  test("drops the changes it already made", async () => {
    await edit(author, article, { title: "Agreed title", tags: ["new"] });

    await edit(admin, article, { title: "Agreed title" });
    assert.deepEqual((await read(author)).pendingChanges.changes, {
      tags: ["new"],
    });

    await edit(admin, article, { tags: ["new"] });
    assert.equal("pendingChanges" in (await read(author)), false);
    assert.deepEqual(await reviewQueue(admin), []);
  });
});
