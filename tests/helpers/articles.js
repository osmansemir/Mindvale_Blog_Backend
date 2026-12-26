import assert from "node:assert/strict";
import { request } from "./api.js";

let articleCount = 0;

const expectStatus = (response, status) => {
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body;
};

/** Create a draft through the API and return it */
export const createDraft = async (author, fields = {}) => {
  articleCount += 1;
  const response = await request("POST", "/articles", {
    token: author.token,
    body: {
      title: `Article ${articleCount}`,
      slug: `article-${articleCount}`,
      description: "A description that is long enough",
      markdown: "# Some markdown content",
      ...fields,
    },
  });
  return expectStatus(response, 201);
};

export const submit = (user, article) =>
  request("POST", `/articles/${article._id}/submit`, { token: user.token });

export const approve = (user, article) =>
  request("POST", `/articles/${article._id}/approve`, { token: user.token });

export const reject = (user, article, reason) =>
  request("POST", `/articles/${article._id}/reject`, {
    token: user.token,
    body: { reason },
  });

/** Create an article and take it through review until it is public */
export const publish = async (author, admin, fields) => {
  const draft = await createDraft(author, fields);
  expectStatus(await submit(author, draft), 200);
  return expectStatus(await approve(admin, draft), 200).article;
};
