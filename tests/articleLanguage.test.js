import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { request, signIn, useApi } from "./helpers/api.js";
import {
  approve,
  createDraft,
  edit,
  publish,
  reviewQueue,
} from "./helpers/articles.js";

useApi();

let author;
let admin;

beforeEach(async () => {
  author = await signIn("author");
  admin = await signIn("admin");
});

const readLanguage = async (article) => {
  const { body } = await request("GET", `/articles/by-id/${article._id}`);
  return body.language;
};

test("an article has the language its author gives, or English", async () => {
  assert.equal((await createDraft(author)).language, "en");

  const draft = await createDraft(author, { language: "de" });
  assert.equal(draft.language, "de");
  const { body } = await edit(author, draft, { language: "tr" });
  assert.equal(body.language, "tr");
});

test("editing something else keeps the language", async () => {
  const draft = await createDraft(author, { language: "de" });

  const { body } = await edit(author, draft, { title: "New title" });
  assert.equal(body.language, "de");
});

test("an invalid code is refused with a clear message", async () => {
  const draft = await createDraft(author);

  for (const language of ["EN", "eng", "e", "", "de-AT", 5, null]) {
    const { status, body } = await edit(author, draft, { language });
    assert.equal(status, 400);
    assert.equal(body.errors[0].field, "language");
    assert.match(body.errors[0].message, /two lowercase letters/);
  }
  const { status } = await request("POST", "/articles", {
    token: author.token,
    body: {
      title: "A title",
      slug: "a-slug",
      description: "A description that is long enough",
      markdown: "# Some markdown content",
      language: "english",
    },
  });
  assert.equal(status, 400);
});

test("a new language for an approved article waits for review", async () => {
  const article = await publish(author, admin);

  const { status, body } = await edit(author, article, { language: "de" });
  assert.equal(status, 202);
  assert.deepEqual(body.pendingChanges.changes, { language: "de" });
  assert.equal(await readLanguage(article), "en");

  const [{ revision }] = await reviewQueue(admin);
  await approve(admin, article, revision);
  assert.equal(await readLanguage(article), "de");
});

test("the public list can be limited to some languages", async () => {
  await publish(author, admin, { title: "English", tags: ["a"] });
  await publish(author, admin, { title: "German", language: "de", tags: ["a"] });
  await publish(author, admin, { title: "Turkish", language: "tr" });

  const find = async (query) => {
    const { body } = await request("GET", `/articles?${query}`);
    return body.data.map(({ title }) => title).sort();
  };
  assert.deepEqual(await find(""), ["English", "German", "Turkish"]);
  assert.deepEqual(await find("language=de"), ["German"]);
  assert.deepEqual(await find("language=de,tr"), ["German", "Turkish"]);
  assert.deepEqual(await find("language=en&language=tr"), [
    "English",
    "Turkish",
  ]);
  assert.deepEqual(await find("language=en,de&tags=a&search=ger"), ["German"]);
  assert.deepEqual(await find("language=fr"), []);
});
