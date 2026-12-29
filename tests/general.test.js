import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import mongoose from "mongoose";
import { getBaseUrl, request, signIn, useApi } from "./helpers/api.js";
import { createDraft } from "./helpers/articles.js";
import { SERVER_ERROR_MESSAGE } from "../middleware/errorMiddleware.js";

useApi();

afterEach(() => {
  delete process.env.ALLOWED_ORIGINS;
  delete process.env.ALLOWED_ORIGIN_PATTERN;
});

// CORS header the API sends to a page on this origin, or null for none
const allowedOriginFor = async (origin) => {
  const response = await fetch(`${getBaseUrl()}/articles`, {
    headers: { Origin: origin },
  });
  return response.headers.get("access-control-allow-origin");
};

const PREVIEW_PATTERN =
  "https://mindvale-blog-frontend-[a-z0-9-]+-osmanshek-2009s-projects\\.vercel\\.app";

test("a server error does not show its details", async () => {
  const author = await signIn("author");
  await createDraft(author);
  // The database refuses every new article, with a message of its own
  await mongoose.connection.db.command({
    collMod: "articles",
    validator: { title: "never this" },
  });

  try {
    const { status, body } = await request("POST", "/articles", {
      token: author.token,
      body: {
        title: "Refused",
        slug: "refused",
        description: "A description that is long enough",
        markdown: "# Some markdown content",
      },
    });
    assert.equal(status, 500);
    assert.deepEqual(body, {
      success: false,
      statusCode: 500,
      message: SERVER_ERROR_MESSAGE,
    });
  } finally {
    await mongoose.connection.db.command({ collMod: "articles", validator: {} });
  }
});

test("pages on other sites get no CORS headers, and no server error", async () => {
  process.env.ALLOWED_ORIGINS = "https://blog.example.com";
  const read = (origin) =>
    fetch(`${getBaseUrl()}/articles`, { headers: { Origin: origin } });

  const other = await read("https://elsewhere.example.org");
  assert.equal(other.status, 200);
  assert.equal(other.headers.get("access-control-allow-origin"), null);

  const allowed = await read("https://blog.example.com");
  assert.equal(
    allowed.headers.get("access-control-allow-origin"),
    "https://blog.example.com",
  );
});

test("a body larger than any valid request is refused", async () => {
  const author = await signIn("author");
  const { status } = await request("POST", "/articles", {
    token: author.token,
    body: { markdown: "x".repeat(600 * 1024) },
  });
  assert.equal(status, 413);
});

test("the health check reports a working database", async () => {
  const { status, body } = await request("GET", "/health");
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "ok" });
});

test("article lists refuse malformed filters", async () => {
  const author = await signIn("author");
  for (const query of [
    "author=not-an-id",
    "author=507f1f77bcf86cd799439011&author=507f1f77bcf86cd799439012",
    "status=unknown",
    "startDate=not-a-date",
    "endDate=not-a-date",
  ]) {
    const { status, body } = await request("GET", `/articles?${query}`);
    assert.equal(status, 400, query);
    assert.equal(body.message, "Invalid query parameters");

    const mine = await request("GET", `/articles/my/articles?${query}`, {
      token: author.token,
    });
    assert.equal(mine.status, 400, query);
  }
});

test("previews that match the origin pattern may call the API", async () => {
  process.env.ALLOWED_ORIGINS = "https://mindvale-blog-frontend.vercel.app";
  process.env.ALLOWED_ORIGIN_PATTERN = PREVIEW_PATTERN;

  for (const origin of [
    "https://mindvale-blog-frontend-a1b2c3d4e-osmanshek-2009s-projects.vercel.app",
    "https://mindvale-blog-frontend-git-feat-login-osmanshek-2009s-projects.vercel.app",
    "https://mindvale-blog-frontend.vercel.app", // Still on the exact list
  ]) {
    assert.equal(await allowedOriginFor(origin), origin, origin);
  }
});

test("the origin pattern must match the whole origin", async () => {
  process.env.ALLOWED_ORIGIN_PATTERN = PREVIEW_PATTERN;

  for (const origin of [
    "https://other-app-a1b2c3d4e-someone-else.vercel.app",
    "https://mindvale-blog-frontend-a1b2c3d4e-someone-else.vercel.app",
    "http://mindvale-blog-frontend-a1b2c3d4e-osmanshek-2009s-projects.vercel.app",
    "https://mindvale-blog-frontend-a1b2c3d4e-osmanshek-2009s-projects.vercel.app.evil.example",
    "https://evil.example/https://mindvale-blog-frontend-a1b2c3d4e-osmanshek-2009s-projects.vercel.app",
    "https://mindvale-blog-frontend-a1b2c3d4e-osmanshek-2009s-projectsXvercel.app",
  ]) {
    assert.equal(await allowedOriginFor(origin), null, origin);
  }
});

test("without a pattern, or with an invalid one, previews are refused", async () => {
  const preview =
    "https://mindvale-blog-frontend-a1b2c3d4e-osmanshek-2009s-projects.vercel.app";
  assert.equal(await allowedOriginFor(preview), null);

  process.env.ALLOWED_ORIGIN_PATTERN = "https://(unclosed";
  assert.equal(await allowedOriginFor(preview), null);

  // Requests still work, the browser just can't read them
  const { status } = await request("GET", "/articles");
  assert.equal(status, 200);
});
