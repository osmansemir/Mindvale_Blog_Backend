import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { request, useApi } from "./helpers/api.js";

useApi();

const LOGIN_LIMIT = 5;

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
