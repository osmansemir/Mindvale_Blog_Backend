import assert from "node:assert/strict";
import { after, afterEach, before } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import app from "../../app.js";
import User from "../../models/User.js";

// The suite only ever talks to its own temporary database. Nothing here loads
// .env, and a MONGO_URI exported in the shell is dropped as well.
delete process.env.MONGO_URI;
delete process.env.RENDER;
process.env.NODE_ENV = "test"; // Turns rate limits off
process.env.JWT_SECRET = "test-only-secret";

export const PASSWORD = "password123";

let baseUrl;
let databaseUri;
let userCount = 0;

/**
 * Run the API on a free port with a temporary database for the current test
 * file, and empty the database after each test
 */
export const useApi = () => {
  let database;
  let server;

  before(async () => {
    database = await MongoMemoryServer.create();
    databaseUri = database.getUri("test");
    await mongoose.connect(databaseUri);
    // Unique indexes must exist before tests rely on them
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  });

  afterEach(async () => {
    await Promise.all(
      Object.values(mongoose.models).map((m) => m.deleteMany({})),
    );
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await database?.stop();
  });
};

/** Address of the running API, for requests that need the raw response */
export const getBaseUrl = () => baseUrl;

/** Connection string of the temporary database, for commands run as a process */
export const getDatabaseUri = () => databaseUri;

/**
 * Send a request to the API
 * @returns {Promise<{status: number, body: any}>} Status and parsed JSON body
 */
export const request = async (
  method,
  path,
  { token, body, headers = {} } = {},
) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

/** Read a path that must succeed, and return its body */
export const get = async (path, user) => {
  const { status, body } = await request("GET", path, { token: user?.token });
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};

/**
 * Create a user with the given role and log in
 * @returns {Promise<{id: string, email: string, token: string}>}
 */
export const signIn = async (role) => {
  userCount += 1;
  const email = `${role}${userCount}@example.com`;
  // Created directly because the API never lets anyone register as admin
  await User.create({ name: `Test ${role}`, email, password: PASSWORD, role });

  const { body } = await request("POST", "/auth/login", {
    body: { email, password: PASSWORD },
  });
  return { id: body.user.id, email, token: body.token };
};
