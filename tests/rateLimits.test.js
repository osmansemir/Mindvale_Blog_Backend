import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { PASSWORD, request, signIn, useApi } from "./helpers/api.js";

useApi();

const LOGIN_LIMIT = 5;
const REGISTER_LIMIT = 5;
const GENERAL_LIMIT = 100;
const READING_LIMIT = 1000;

beforeEach(() => {
  delete process.env.NODE_ENV; // Rate limits are off when this is "test"
});

afterEach(() => {
  process.env.NODE_ENV = "test";
  delete process.env.RENDER;
});

// Counts are kept for the whole file, so each test uses its own visitor IPs
const attemptLogin = async (visitorIp) => {
  const { status } = await request("POST", "/auth/login", {
    headers: { "CF-Connecting-IP": visitorIp },
    body: { email: "nobody@example.com", password: "password123" },
  });
  return status;
};

test("on Render, each visitor has their own limit", async () => {
  process.env.RENDER = "true";

  for (let i = 0; i < LOGIN_LIMIT; i += 1) {
    assert.equal(await attemptLogin("203.0.113.1"), 400);
  }
  assert.equal(await attemptLogin("203.0.113.1"), 429);
  assert.equal(await attemptLogin("203.0.113.2"), 400);
});

test("elsewhere, a forged visitor IP does not avoid the limit", async () => {
  for (let i = 0; i < LOGIN_LIMIT; i += 1) {
    assert.equal(await attemptLogin(`198.51.100.${i}`), 400);
  }
  assert.equal(await attemptLogin("198.51.100.99"), 429);
});

// Sends the requests from one visitor, in batches, and counts the statuses
const countStatuses = async (visitorIp, method, paths) => {
  const counts = {};
  for (let i = 0; i < paths.length; i += 50) {
    const responses = await Promise.all(
      paths.slice(i, i + 50).map((path) => send(visitorIp, method, path)),
    );
    for (const { status } of responses) {
      counts[status] = (counts[status] ?? 0) + 1;
    }
  }
  return counts;
};

const send = (visitorIp, method, path) =>
  request(method, path, { headers: { "CF-Connecting-IP": visitorIp } });

const PUBLIC_PATHS = [
  "/articles",
  "/articles/slugs",
  "/articles/tags",
  "/articles/no-such-article",
  "/articles/by-id/507f1f77bcf86cd799439011",
  "/articles/user/507f1f77bcf86cd799439011",
];

test("public reading has a limit of its own, shared by all its paths", async () => {
  process.env.RENDER = "true";
  const visitor = "203.0.113.10";
  const paths = Array.from(
    { length: READING_LIMIT },
    (_, i) => PUBLIC_PATHS[i % PUBLIC_PATHS.length],
  );

  const counts = await countStatuses(visitor, "GET", paths);
  assert.equal(counts[429], undefined);
  for (const path of PUBLIC_PATHS) {
    const { status, body } = await send(visitor, "GET", path);
    assert.equal(status, 429, path);
    assert.deepEqual(body, {
      success: false,
      statusCode: 429,
      message: "Too many requests. Please try again after 15 minutes.",
    });
  }

  // Other requests are still answered, and so are other visitors
  assert.equal((await send(visitor, "GET", "/auth/me")).status, 401);
  assert.equal(await attemptLogin(visitor), 400);
  assert.equal((await send("203.0.113.11", "GET", "/articles")).status, 200);
});

test("all other requests keep the general limit and leave reading alone", async () => {
  process.env.RENDER = "true";
  const visitor = "203.0.113.20";
  const others = [
    ["GET", "/auth/me"],
    ["GET", "/users"],
    ["GET", "/articles/my/articles"],
    ["GET", "/articles/admin/pending"],
    ["PUT", "/articles/507f1f77bcf86cd799439011"],
  ];

  for (const [method, path] of others) {
    const paths = Array(GENERAL_LIMIT / others.length).fill(path);
    assert.deepEqual(await countStatuses(visitor, method, paths), {
      401: paths.length,
    });
  }
  for (const [method, path] of others) {
    assert.equal((await send(visitor, method, path)).status, 429, path);
  }
  assert.equal((await send(visitor, "GET", "/articles")).status, 200);
});

// Earlier tests use up the limit of the address these logins come from, so
// they are made with limits off
const signInFreely = async (role) => {
  process.env.NODE_ENV = "test";
  try {
    return await signIn(role);
  } finally {
    delete process.env.NODE_ENV;
  }
};

test("only failed logins count towards the login limit", async () => {
  process.env.RENDER = "true";
  const visitor = "203.0.113.30";
  const { email } = await signInFreely("user");
  const login = async (password) => {
    const { status } = await request("POST", "/auth/login", {
      headers: { "CF-Connecting-IP": visitor },
      body: { email, password },
    });
    return status;
  };

  for (let i = 0; i < LOGIN_LIMIT + 2; i += 1) {
    assert.equal(await login(PASSWORD), 200);
  }
  for (let i = 0; i < LOGIN_LIMIT; i += 1) {
    assert.equal(await login("wrong-password"), 400);
  }
  assert.equal(await login(PASSWORD), 429);
});

test("registering has a limit of its own", async () => {
  process.env.RENDER = "true";
  const visitor = "203.0.113.40";
  const register = async (i) => {
    const { status } = await request("POST", "/auth/register", {
      headers: { "CF-Connecting-IP": visitor },
      body: { name: "Visitor", email: `limit${i}@example.com`, password: PASSWORD },
    });
    return status;
  };

  for (let i = 0; i < REGISTER_LIMIT; i += 1) {
    assert.equal(await register(i), 201);
  }
  assert.equal(await register(REGISTER_LIMIT), 429);
  assert.equal(await attemptLogin(visitor), 400);
});

test("upgrading to author is limited per account, not per address", async () => {
  process.env.RENDER = "true";
  const visitor = "203.0.113.50";
  const upgrade = async (user) => {
    const { status } = await request("PUT", "/users/me/upgrade-to-author", {
      token: user.token,
      headers: { "CF-Connecting-IP": visitor },
    });
    return status;
  };

  const first = await signInFreely("user");
  assert.equal(await upgrade(first), 200);
  assert.equal(await upgrade(first), 400); // Already an author
  assert.equal(await upgrade(first), 400);
  assert.equal(await upgrade(first), 429);
  assert.equal(await upgrade(await signInFreely("user")), 200);
});

test("an admin can change more than a few roles in an hour", async () => {
  process.env.RENDER = "true";
  const admin = await signInFreely("admin");
  for (let i = 0; i < 10; i += 1) {
    const user = await signInFreely("user");
    const { status } = await request("PUT", `/users/${user.id}/role`, {
      token: admin.token,
      headers: { "CF-Connecting-IP": "203.0.113.60" },
      body: { role: "author" },
    });
    assert.equal(status, 200);
  }
});
