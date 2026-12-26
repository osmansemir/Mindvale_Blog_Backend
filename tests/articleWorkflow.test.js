import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import mongoose from "mongoose";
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

const REASON = "Please add more details";

let author;
let otherAuthor;
let admin;

beforeEach(async () => {
  author = await signIn("author");
  otherAuthor = await signIn("author");
  admin = await signIn("admin");
});

const readById = (article, user) =>
  request("GET", `/articles/by-id/${article._id}`, { token: user?.token });

const listIds = async (path, user) => {
  const { body } = await request("GET", path, { token: user?.token });
  return body.data.map((article) => article._id);
};

describe("review workflow", () => {
  test("a draft becomes public once submitted and approved", async () => {
    const draft = await createDraft(author);
    assert.equal(draft.status, "draft");

    const submitted = await submit(author, draft);
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.article.status, "pending");

    const pending = await request("GET", "/articles/admin/pending", {
      token: admin.token,
    });
    assert.deepEqual(
      pending.body.data.map((article) => article._id),
      [draft._id],
    );

    const approved = await approve(admin, draft);
    assert.equal(approved.status, 200);
    assert.equal(approved.body.article.status, "approved");
    assert.equal(approved.body.article.reviewedBy._id, admin.id);

    const read = await readById(draft);
    assert.equal(read.status, 200);
    assert.equal(read.body.title, draft.title);
  });

  test("a rejected article shows the reason and can be resubmitted", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);

    const rejected = await reject(admin, draft, REASON);
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.article.status, "rejected");

    const mine = await request("GET", "/articles/my/articles?status=rejected", {
      token: author.token,
    });
    assert.equal(mine.body.data.length, 1);
    assert.equal(mine.body.data[0].rejectionReason, REASON);

    const resubmitted = await submit(author, draft);
    assert.equal(resubmitted.status, 200);
    assert.equal(resubmitted.body.article.status, "pending");
    assert.equal(resubmitted.body.article.rejectionReason, null);
  });

  test("a rejection needs a reason", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);

    const missing = await reject(admin, draft, undefined);
    assert.equal(missing.status, 400);
    assert.deepEqual(missing.body.errors, [
      { field: "reason", message: "Rejection reason is required" },
    ]);

    const tooShort = await reject(admin, draft, "Too short");
    assert.equal(tooShort.status, 400);
    assert.deepEqual(tooShort.body.errors, [
      {
        field: "reason",
        message: "Rejection reason must be at least 10 characters",
      },
    ]);
  });

  test("only pending articles can be reviewed", async () => {
    const draft = await createDraft(author);

    assert.equal((await approve(admin, draft)).status, 400);
    assert.equal((await reject(admin, draft, REASON)).status, 400);
  });

  test("a review of a new article is refused if the author has edited since", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);
    const [{ revision }] = await reviewQueue(admin);
    await edit(author, draft, { title: "Not reviewed yet" });

    for (const review of [
      await approve(admin, draft, revision),
      await reject(admin, draft, REASON, revision),
    ]) {
      assert.equal(review.status, 409);
      assert.match(review.body.message, /edited or reviewed after you opened it/);
    }
    assert.equal((await readById(draft)).status, 404);

    const [latest] = await reviewQueue(admin);
    assert.equal(latest.status, "pending");
    const approved = await approve(admin, draft, latest.revision);
    assert.equal(approved.status, 200);
    assert.equal(approved.body.article.title, "Not reviewed yet");
  });

  test("an edit made during the approval never goes live unreviewed", async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const draft = await createDraft(author);
      await submit(author, draft);
      const [{ revision }] = await reviewQueue(admin);

      const [approval] = await Promise.all([
        approve(admin, draft, revision),
        edit(author, draft, { title: "Not reviewed" }),
      ]);
      const read = await readById(draft);
      if (approval.status === 200) {
        assert.equal(read.body.title, draft.title);
      } else {
        assert.equal(approval.status, 409);
        assert.equal(read.status, 404);
        await approve(admin, draft); // Empty the queue for the next attempt
      }
    }
  });

  test("an empty revision is refused instead of skipping the check", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);

    assert.equal((await approve(admin, draft, "")).status, 400);
    assert.equal((await readById(draft)).status, 404);
  });

  test("a new article can be rejected by its latest revision", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);
    const [{ revision }] = await reviewQueue(admin);

    const { status, body } = await reject(admin, draft, REASON, revision);
    assert.equal(status, 200);
    assert.equal(body.article.rejectionReason, REASON);
  });

  test("pending and approved articles cannot be submitted", async () => {
    const article = await createDraft(author);
    await submit(author, article);
    assert.equal((await submit(author, article)).status, 400);

    await approve(admin, article);
    assert.equal((await submit(author, article)).status, 400);
  });

  test("authors cannot submit someone else's draft", async () => {
    const draft = await createDraft(author);

    assert.equal((await submit(otherAuthor, draft)).status, 403);
  });

  test("authors cannot review articles", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);

    assert.equal((await approve(author, draft)).status, 403);
    assert.equal((await reject(author, draft, REASON)).status, 403);
  });

  test("users who are not authors cannot create articles", async () => {
    const user = await signIn("user");

    const { status } = await request("POST", "/articles", {
      token: user.token,
      body: {},
    });
    assert.equal(status, 403);
  });
});

describe("visibility of unapproved articles", () => {
  // One article in each unapproved status
  const createUnapproved = async () => {
    const draft = await createDraft(author);
    const pending = await createDraft(author);
    await submit(author, pending);
    const rejected = await createDraft(author);
    await submit(author, rejected);
    await reject(admin, rejected, REASON);
    return [draft, pending, rejected];
  };

  test("only the author and admins can read them", async () => {
    for (const article of await createUnapproved()) {
      const paths = [
        `/articles/by-id/${article._id}`,
        `/articles/${article.slug}`,
      ];
      for (const path of paths) {
        const statusFor = async (user) =>
          (await request("GET", path, { token: user?.token })).status;

        assert.equal(await statusFor(undefined), 404);
        assert.equal(await statusFor(otherAuthor), 404);
        assert.equal(await statusFor(author), 200);
        assert.equal(await statusFor(admin), 200);
      }
    }
  });

  test("an author's article list includes them only for that author and admins", async () => {
    await createUnapproved();
    const approved = await publish(author, admin);

    const idsFor = (user) => listIds(`/articles/user/${author.id}`, user);

    assert.deepEqual(await idsFor(undefined), [approved._id]);
    assert.deepEqual(await idsFor(otherAuthor), [approved._id]);
    assert.equal((await idsFor(author)).length, 4);
    assert.equal((await idsFor(admin)).length, 4);
  });

  test("the main list includes them only when an admin filters by status", async () => {
    const [draft] = await createUnapproved();
    const approved = await publish(author, admin);

    const idsFor = (user) => listIds("/articles?status=draft", user);

    assert.deepEqual(await idsFor(undefined), [approved._id]);
    assert.deepEqual(await idsFor(author), [approved._id]);
    assert.deepEqual(await idsFor(admin), [draft._id]);
  });

  test("their slugs and tags are not listed", async () => {
    await createDraft(author, { tags: ["hidden"] });
    const approved = await publish(author, admin, { tags: ["shown"] });

    const slugs = await request("GET", "/articles/slugs");
    assert.deepEqual(
      slugs.body.map((article) => article.slug),
      [approved.slug],
    );
    const tags = await request("GET", "/articles/tags");
    assert.deepEqual(tags.body, ["shown"]);
  });

  test("a deleted author's token no longer gives access", async () => {
    const draft = await createDraft(author);
    const deletion = await request("DELETE", `/users/${author.id}`, {
      token: admin.token,
    });
    assert.equal(deletion.status, 200);

    assert.equal((await readById(draft, author)).status, 404);
  });
});

describe("articles stored without newer fields", () => {
  const removeField = (article, field) =>
    mongoose.connection
      .collection("articles")
      .updateOne(
        { _id: new mongoose.Types.ObjectId(article._id) },
        { $unset: { [field]: 1 } },
      );

  test("a draft without a status can still be edited", async () => {
    for (const user of [author, admin]) {
      const draft = await createDraft(author);
      await removeField(draft, "status");

      const { status, body } = await edit(user, draft, { title: "New title" });
      assert.equal(status, 200, JSON.stringify(body));
      assert.equal(body.title, "New title");
    }
  });

  test("a pending article without updatedAt can still be reviewed", async () => {
    const draft = await createDraft(author);
    await submit(author, draft);
    await removeField(draft, "updatedAt");

    const [{ revision }] = await reviewQueue(admin);
    await edit(author, draft, { title: "Not reviewed yet" });
    assert.equal((await approve(admin, draft, revision)).status, 409);

    await removeField(draft, "updatedAt");
    assert.equal((await approve(admin, draft, revision)).status, 200);
  });
});
