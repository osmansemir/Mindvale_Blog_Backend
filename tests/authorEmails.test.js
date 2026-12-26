import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import { publish } from "./helpers/articles.js";

useApi();

let author;
let admin;
let article;

beforeEach(async () => {
  author = await signIn("author");
  admin = await signIn("admin");
  article = await publish(author, admin);
});

const endpoints = {
  "the article list": () => "/articles",
  "an author's articles": () => `/articles/user/${author.id}`,
  "an article by slug": () => `/articles/${article.slug}`,
  "an article by id": () => `/articles/by-id/${article._id}`,
};

for (const [name, path] of Object.entries(endpoints)) {
  test(`${name} includes the author's email only for admins`, async () => {
    const readAuthor = async (user) => {
      const { status, body } = await request("GET", path(), {
        token: user?.token,
      });
      assert.equal(status, 200);
      return (body.data ? body.data[0] : body).author;
    };
    const publicAuthor = {
      _id: author.id,
      name: "Test author",
      role: "author",
    };

    assert.deepEqual(await readAuthor(undefined), publicAuthor);
    assert.deepEqual(await readAuthor(await signIn("user")), publicAuthor);
    assert.deepEqual(await readAuthor(admin), {
      ...publicAuthor,
      email: author.email,
    });
  });
}
