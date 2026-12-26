import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import mongoose from "mongoose";
import {
  getDatabaseUri,
  PASSWORD,
  request,
  signIn,
  useApi,
} from "./helpers/api.js";

useApi();

/** Run the package.json script the way an operator does */
const makeAdmin = async (args, uri = getDatabaseUri()) => {
  const child = spawn(
    process.execPath,
    ["--run", "make-admin", "--", ...args],
    { env: { ...process.env, MONGO_URI: uri } },
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  return { exitCode, output };
};

const getAccount = async ({ token }) => {
  const { body } = await request("GET", "/auth/me", { token });
  return body.user;
};

test("the command promotes the user with that email to admin", async () => {
  const user = await signIn("user");
  const bystander = await signIn("author");

  const { exitCode, output } = await makeAdmin([user.email]);
  assert.equal(exitCode, 0, output);
  assert.match(output, new RegExp(`${user.email} is now an admin`));
  assert.equal((await getAccount(user)).role, "admin");
  assert.equal((await getAccount(bystander)).role, "author");
});

test("the email matches however it is capitalised", async () => {
  const user = await signIn("user");

  const { exitCode, output } = await makeAdmin([user.email.toUpperCase()]);
  assert.equal(exitCode, 0, output);
  assert.equal((await getAccount(user)).role, "admin");
});

test("a promoted user keeps their password", async () => {
  const user = await signIn("user");
  await makeAdmin([user.email]);

  const { status, body } = await request("POST", "/auth/login", {
    body: { email: user.email, password: PASSWORD },
  });
  assert.equal(status, 200);
  assert.equal(body.user.role, "admin");
});

test("the command shows which database it is connected to", async () => {
  const user = await signIn("user");
  const { host } = new URL(getDatabaseUri());

  const { output } = await makeAdmin([user.email]);
  assert.match(output, new RegExp(`Database: test on ${host}\\b`));
});

test("an unknown email is an error and creates no user", async () => {
  const admin = await signIn("admin");

  const { exitCode, output } = await makeAdmin(["nobody@example.com"]);
  assert.equal(exitCode, 1, output);
  assert.match(output, /No user is registered with nobody@example\.com/);

  const { body: users } = await request("GET", "/users", {
    token: admin.token,
  });
  assert.deepEqual(
    users.map(({ email }) => email),
    [admin.email],
  );
});

test("an unknown email leaves an empty database empty", async () => {
  const emptyDatabase = mongoose.connection.useDb("empty");
  const uri = new URL(getDatabaseUri());
  uri.pathname = "/empty";

  const { exitCode, output } = await makeAdmin(["nobody@example.com"], uri);
  assert.equal(exitCode, 1, output);
  assert.match(output, /Database: empty on /);
  assert.deepEqual(await emptyDatabase.listCollections(), []);
});

test("someone who is already an admin is left unchanged", async () => {
  const admin = await signIn("admin");
  const before = await getAccount(admin);

  const { exitCode, output } = await makeAdmin([admin.email]);
  assert.equal(exitCode, 0, output);
  assert.match(output, new RegExp(`${admin.email} is already an admin`));
  assert.deepEqual(await getAccount(admin), before);
});

test("the command explains its usage unless given exactly one email", async () => {
  const user = await signIn("user");

  for (const args of [[], [""], [user.email, "other@example.com"]]) {
    const { exitCode, output } = await makeAdmin(args);
    assert.equal(exitCode, 1, output);
    assert.match(output, /Usage: pnpm make-admin <email>/);
  }
  assert.equal((await getAccount(user)).role, "user");
});

test("a failed connection does not reveal the credentials", async () => {
  const uri = new URL(getDatabaseUri());
  uri.username = "db-operator";
  uri.password = "db-secret";

  const { exitCode, output } = await makeAdmin(["user@example.com"], uri);
  assert.equal(exitCode, 1, output);
  assert.match(output, /Error connecting to MongoDB/);
  assert.doesNotMatch(output, /db-operator|db-secret/);
});
