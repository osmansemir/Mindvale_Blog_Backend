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

export const edit = (user, article, body) =>
  request("PUT", `/articles/${article._id}`, { token: user.token, body });

export const remove = (user, article) =>
  request("DELETE", `/articles/${article._id}`, { token: user?.token });

export const approve = (user, article, revision) =>
  request("POST", `/articles/${article._id}/approve`, {
    token: user.token,
    body: revision === undefined ? undefined : { revision },
  });

export const reject = (user, article, reason, revision) =>
  request("POST", `/articles/${article._id}/reject`, {
    token: user.token,
    body: { reason, revision },
  });

/** Everything waiting for an admin's review */
export const reviewQueue = async (admin, query = "") => {
  const response = await request("GET", `/articles/admin/pending${query}`, {
    token: admin.token,
  });
  return expectStatus(response, 200).data;
};

/** Create an article and take it through review until it is public */
export const publish = async (author, admin, fields) => {
  const draft = await createDraft(author, fields);
  expectStatus(await submit(author, draft), 200);
  return expectStatus(await approve(admin, draft), 200).article;
};
