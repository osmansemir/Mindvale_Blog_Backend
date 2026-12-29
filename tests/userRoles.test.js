import assert from "node:assert/strict";
import { test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";

useApi();

const currentRole = async ({ token }) => {
  const { body } = await request("GET", "/auth/me", { token });
  return body.user.role;
};

test("a user who upgrades to author gets their updated account back", async () => {
  const user = await signIn("user");

  const { status, body } = await request("PUT", "/users/me/upgrade-to-author", {
    token: user.token,
  });
  assert.equal(status, 200);
  assert.equal(body.user.role, "author");
  assert.equal("password" in body.user, false);
  assert.equal(await currentRole(user), "author");
});

test("an admin who changes a role gets the updated user back", async () => {
  const admin = await signIn("admin");
  const user = await signIn("user");

  const { status, body } = await request("PUT", `/users/${user.id}/role`, {
    token: admin.token,
    body: { role: "admin" },
  });
  assert.equal(status, 200);
  assert.equal(body.user.role, "admin");
  assert.equal("password" in body.user, false);
  assert.equal(await currentRole(user), "admin");
});

test("an admin cannot delete their own account", async () => {
  const admin = await signIn("admin");

  const { status, body } = await request("DELETE", `/users/${admin.id}`, {
    token: admin.token,
  });
  assert.equal(status, 403);
  assert.match(body.message, /another admin/);
  assert.equal(await currentRole(admin), "admin");

  const otherAdmin = await signIn("admin");
  const deletion = await request("DELETE", `/users/${admin.id}`, {
    token: otherAdmin.token,
  });
  assert.equal(deletion.status, 200);
});
