import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { request, signIn, useApi } from "./helpers/api.js";

useApi();

const jane = {
  name: "Jane Doe",
  email: "jane@example.com",
  password: "password123",
};

const register = (body) => request("POST", "/auth/register", { body });
const login = (body) => request("POST", "/auth/login", { body });

const assertInvalid = (response, errors) => {
  assert.equal(response.status, 400);
  assert.deepEqual(response.body, {
    success: false,
    statusCode: 400,
    message: "Validation failed",
    errors,
  });
};

describe("registration", () => {
  test("a visitor can register, log in and see their account", async () => {
    const registered = await register(jane);
    assert.equal(registered.status, 201);
    assert.deepEqual(registered.body, {
      message: "User registered successfully",
    });

    const { status, body } = await login({
      email: jane.email,
      password: jane.password,
    });
    assert.equal(status, 200);
    assert.equal(body.message, "Login successful");
    assert.equal(body.user.name, "Jane Doe");
    assert.equal(body.user.email, "jane@example.com");
    assert.equal(body.user.role, "user");

    const me = await request("GET", "/auth/me", { token: body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, "jane@example.com");
    assert.equal("password" in me.body.user, false);
  });

  test("the password is stored hashed", async () => {
    await register(jane);

    // Read from the database because the API never returns passwords
    const stored = await User.collection.findOne({ email: jane.email });
    assert.notEqual(stored.password, jane.password);
    assert.equal(await bcrypt.compare(jane.password, stored.password), true);
  });

  test("a visitor can register as an author", async () => {
    await register({ ...jane, role: "author" });

    const { body } = await login(jane);
    assert.equal(body.user.role, "author");
  });

  test("nobody can register as an admin", async () => {
    assertInvalid(await register({ ...jane, role: "admin" }), [
      { field: "role", message: "Role must be either 'user' or 'author'" },
    ]);
  });

  test("an email can only be registered once, whatever its case", async () => {
    await register(jane);

    const { status, body } = await register({
      ...jane,
      email: "JANE@example.com",
    });
    assert.equal(status, 400);
    assert.equal(body.message, "Email already registered");
  });

  test("missing fields are reported as required", async () => {
    assertInvalid(await register({}), [
      { field: "name", message: "Name is required" },
      { field: "email", message: "Email is required" },
      { field: "password", message: "Password is required" },
    ]);
  });

  test("fields of the wrong type are reported as such", async () => {
    assertInvalid(await register({ name: 1, email: 2, password: 3 }), [
      { field: "name", message: "Name must be a string" },
      { field: "email", message: "Email must be a string" },
      { field: "password", message: "Password must be a string" },
    ]);
  });

  test("a password has at least 8 characters, spaces included", async () => {
    for (const password of [" passw ", " ".repeat(7), ""]) {
      assertInvalid(await register({ ...jane, password }), [
        {
          field: "password",
          message: "Password must be at least 8 characters",
        },
      ]);
    }

    const eight = await register({ ...jane, password: " passwo " });
    assert.equal(eight.status, 201);
  });

  test("a password has at most 72 bytes", async () => {
    const tooLong = {
      "73 one-byte characters": "x".repeat(73),
      "37 two-byte characters": "é".repeat(37),
      "19 four-byte characters": "😀".repeat(19),
      "72 characters and a space": `${"x".repeat(72)} `,
    };
    for (const [name, password] of Object.entries(tooLong)) {
      const response = await register({ ...jane, password });
      assert.equal(response.status, 400, name);
      assertInvalid(response, [
        { field: "password", message: "Password must not exceed 72 bytes" },
      ]);
    }
  });

  test("every character of the longest passwords counts", async () => {
    const longest = {
      "ascii@example.com": "x".repeat(72),
      "accents@example.com": "é".repeat(36),
      "emoji@example.com": "😀".repeat(18),
    };
    for (const [email, password] of Object.entries(longest)) {
      assert.equal((await register({ ...jane, email, password })).status, 201);
      assert.equal((await login({ email, password })).status, 200);

      const shortened = [...password].slice(0, -1).join("");
      const { status } = await login({ email, password: shortened });
      assert.equal(status, 400);
    }
  });

  test("a password cannot be made only of spaces", async () => {
    for (const password of [" ".repeat(8), "\t\n".repeat(4)]) {
      assertInvalid(await register({ ...jane, password }), [
        {
          field: "password",
          message: "Password must not be made only of spaces",
        },
      ]);
    }
  });

  test("badly formatted fields are reported with the reason", async () => {
    assertInvalid(
      await register({ name: "J", email: "not-an-email", password: "short" }),
      [
        { field: "name", message: "Name must be at least 2 characters" },
        { field: "email", message: "Invalid email format" },
        {
          field: "password",
          message: "Password must be at least 8 characters",
        },
      ],
    );
  });
});

describe("login", () => {
  test("a user registered before the Mongoose 9 upgrade can log in", async () => {
    // Exactly as Mongoose 8.24.15 stored it, inserted without running any hooks
    await User.collection.insertOne({
      name: "Jane Doe",
      email: "jane@example.com",
      password: "$2b$10$ecU/4ZIWK6gFUXFoD.plYe7I8PwiXfKT9aSCBhgoORhxElA7v720e",
      role: "user",
      createdAt: new Date("2026-12-26T13:44:16.671Z"),
      updatedAt: new Date("2026-12-26T13:44:16.671Z"),
      __v: 0,
    });

    const { status, body } = await login({
      email: "jane@example.com",
      password: "password123",
    });
    assert.equal(status, 200);
    assert.equal(body.user.name, "Jane Doe");
  });

  test("users whose passwords break the current rules can log in", async () => {
    const olderPasswords = {
      "long@example.com": "x".repeat(100),
      "spaces@example.com": " ".repeat(8),
    };
    for (const [email, password] of Object.entries(olderPasswords)) {
      // Created directly because registration no longer accepts them
      await User.create({ ...jane, email, password });
      assert.equal((await login({ email, password })).status, 200);
    }
  });

  test("a wrong password and an unknown email get the same answer", async () => {
    await register(jane);

    const attempts = [
      { email: jane.email, password: "wrong-password" },
      { email: "nobody@example.com", password: jane.password },
    ];
    for (const attempt of attempts) {
      const { status, body } = await login(attempt);
      assert.equal(status, 400);
      assert.equal(body.message, "Invalid email or password");
      assert.equal("token" in body, false);
    }
  });

  test("missing fields are reported as required", async () => {
    assertInvalid(await login({}), [
      { field: "email", message: "Email is required" },
      { field: "password", message: "Password is required" },
    ]);
  });

  test("an empty password is reported as required", async () => {
    assertInvalid(await login({ email: jane.email, password: "" }), [
      { field: "password", message: "Password is required" },
    ]);
  });

  test("spaces around a password are part of it", async () => {
    const passwords = {
      "leading@example.com": " password123",
      "trailing@example.com": "password123 ",
      "both@example.com": " password123 ",
    };
    for (const [email, password] of Object.entries(passwords)) {
      assert.equal((await register({ ...jane, email, password })).status, 201);

      assert.equal((await login({ email, password })).status, 200);

      const { status, body } = await login({ email, password: "password123" });
      assert.equal(status, 400);
      assert.equal(body.message, "Invalid email or password");
    }
  });

  test("spaces inside a password are part of it", async () => {
    await register({ ...jane, password: "pass word 123" });

    const exact = await login({ ...jane, password: "pass word 123" });
    assert.equal(exact.status, 200);
    const without = await login({ ...jane, password: "password123" });
    assert.equal(without.status, 400);
  });

  test("spaces cannot be added to a password that has none", async () => {
    await register(jane);

    const { status } = await login({ ...jane, password: " password123 " });
    assert.equal(status, 400);
  });
});

describe("tokens", () => {
  test("requests without a valid token are rejected", async () => {
    const missing = await request("GET", "/auth/me");
    assert.equal(missing.status, 401);

    const invalid = await request("GET", "/auth/me", { token: "not-a-token" });
    assert.equal(invalid.status, 401);
    assert.equal(invalid.body.message, "Invalid token. Please log in again.");
  });

  test("the token of a deleted user is rejected", async () => {
    const admin = await signIn("admin");
    const author = await signIn("author");

    const before = await request("GET", "/auth/me", { token: author.token });
    assert.equal(before.status, 200);

    const deletion = await request("DELETE", `/users/${author.id}`, {
      token: admin.token,
    });
    assert.equal(deletion.status, 200);

    const after = await request("GET", "/auth/me", { token: author.token });
    assert.equal(after.status, 401);
    assert.equal(after.body.message, "User no longer exists");
  });
});
