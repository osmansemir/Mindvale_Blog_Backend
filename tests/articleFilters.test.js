import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import { publish } from "./helpers/articles.js";

useApi();

beforeEach(async () => {
  const author = await signIn("author");
  const admin = await signIn("admin");
  const articles = [
    { title: "Learning C++ (part 1)", tags: ["c++", "beginner"] },
    { title: "Learning Node", tags: ["node"] },
    {
      title: "Cooking pasta",
      description: "Nothing about learning code",
      tags: ["food & drink"],
    },
  ];
  for (const article of articles) await publish(author, admin, article);
});

// Titles matching the given query params, in alphabetical order
const find = async (...params) => {
  const { status, body } = await request(
    "GET",
    `/articles?${new URLSearchParams(params)}`,
  );
  assert.equal(status, 200, JSON.stringify(body));
  return body.data.map((article) => article.title).sort();
};

const CPP = "Learning C++ (part 1)";
const NODE = "Learning Node";
const PASTA = "Cooking pasta";

describe("search", () => {
  test("matches titles and descriptions, ignoring case", async () => {
    assert.deepEqual(await find(["search", "LEARNING"]), [PASTA, CPP, NODE]);
    assert.deepEqual(await find(["search", "about learning"]), [PASTA]);
    assert.deepEqual(await find(["search", "missing"]), []);
  });

  test("matches special characters literally", async () => {
    assert.deepEqual(await find(["search", "C++"]), [CPP]);
    assert.deepEqual(await find(["search", "(part 1)"]), [CPP]);
    assert.deepEqual(await find(["search", "("]), [CPP]);
    assert.deepEqual(await find(["search", ".*"]), []);
    assert.deepEqual(await find(["search", "["]), []);
  });

  test("joins repeated values into one phrase", async () => {
    assert.deepEqual(
      await find(["search", "Learning"], ["search", "Node"]),
      [NODE],
    );
  });
});

describe("tag filter", () => {
  test("matches any of the comma-separated tags", async () => {
    assert.deepEqual(await find(["tags", "node"]), [NODE]);
    assert.deepEqual(await find(["tags", "node,beginner"]), [CPP, NODE]);
    assert.deepEqual(await find(["tags", "missing"]), []);
  });

  test("matches tags with special characters", async () => {
    assert.deepEqual(await find(["tags", "c++"]), [CPP]);
    assert.deepEqual(await find(["tags", "food & drink"]), [PASTA]);
    assert.deepEqual(await find(["tags", ".*"]), []);
  });

  test("matches any of the repeated values", async () => {
    assert.deepEqual(
      await find(["tags", "node"], ["tags", "food & drink,c++"]),
      [PASTA, CPP, NODE],
    );
  });

  test("combines with search", async () => {
    assert.deepEqual(
      await find(["tags", "node,food & drink"], ["search", "pasta"]),
      [PASTA],
    );
  });
});
