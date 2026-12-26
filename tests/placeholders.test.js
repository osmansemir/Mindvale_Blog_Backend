import assert from "node:assert/strict";
import { test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import { createDraft, publish, reviewQueue } from "./helpers/articles.js";
import { runScript } from "./helpers/command.js";

useApi();

const placeholders = (action) => runScript("placeholders", [action]);

const listArticles = async (admin, status) => {
  const path = `/articles?limit=100&status=${status}`;
  const { body } = await request("GET", path, { token: admin.token });
  return body.data;
};

test("placeholders cover every status and can be removed again", async () => {
  const admin = await signIn("admin");
  const real = await publish(await signIn("author"), admin);

  const added = await placeholders("add");
  assert.equal(added.exitCode, 0, added.output);
  for (const status of ["draft", "pending", "approved", "rejected"]) {
    const articles = await listArticles(admin, status);
    assert.ok(articles.length >= 2, `${status} articles`);
  }
  const queue = await reviewQueue(admin, "?limit=100");
  for (const type of ["new", "changes"]) {
    assert.ok(queue.some(({ reviewType }) => reviewType === type));
  }

  const [, password] = added.output.match(/password (\w+)/);
  const login = await request("POST", "/auth/login", {
    body: { email: "maya@placeholder.example", password },
  });
  assert.equal(login.status, 200);

  const again = await placeholders("add");
  assert.equal(again.exitCode, 1, again.output);

  const removed = await placeholders("remove");
  assert.equal(removed.exitCode, 0, removed.output);
  const left = await listArticles(admin, "approved");
  assert.deepEqual(
    left.map(({ _id }) => _id),
    [real._id],
  );
  const { body: users } = await request("GET", "/users", {
    token: admin.token,
  });
  assert.equal(users.length, 2);
});

test("placeholders never replace an existing article", async () => {
  await signIn("admin");
  await createDraft(await signIn("author"), { slug: "post-without-tags" });

  const { exitCode, output } = await placeholders("add");
  assert.equal(exitCode, 1);
  assert.match(output, /already uses the slug "post-without-tags"/);
});
