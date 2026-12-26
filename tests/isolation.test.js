import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";

// Stands in for the database configured for the app
process.env.MONGO_URI = "mongodb://configured-database.invalid:27017/app";

test("loading the app does not connect to a database", async () => {
  await import("../app.js");

  assert.equal(mongoose.connection.readyState, mongoose.STATES.disconnected);
});

test("the test helpers discard the configured database", async () => {
  await import("./helpers/api.js");

  assert.equal(process.env.MONGO_URI, undefined);
});
