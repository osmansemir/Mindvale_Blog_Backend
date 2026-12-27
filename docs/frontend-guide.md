# Frontend guide

What a client of this API needs to know. The [README](../README.md#-api-endpoints) has the full request and response of every endpoint.

## An API to build against

```sh
pnpm install
PORT=5000 pnpm test:curl --serve
```

This needs `curl` and `jq`. It starts the real API on `http://localhost:5000/api` with a temporary database, placeholder articles in every status, and rate limits turned off. It prints a password and tokens for an admin, two authors and a user. Pages on `http://localhost:3000` and `http://localhost:5173` may call it.

Against any other server, the frontend's address must be in the API's `ALLOWED_ORIGINS`. Otherwise the request fails with a `500` that the browser reports as a CORS error.

## Signing in

- `POST /auth/login` returns `token` and `user`. Send the token as `Authorization: Bearer <token>`. It lasts one day, and there is no refresh token or logout endpoint.
- `GET /auth/me` returns `{ "user": ... }`. The ID is `_id` there and `id` in the login response.
- A wrong email or password is `400`, not `401`. A `401` means the token is missing, invalid or expired, so ask the user to log in again.
- Role changes apply at once, with the same token.
- Passwords are 8 characters to 72 **bytes**. Check bytes, not characters: `new TextEncoder().encode(password).length`. Do not trim them.
- Register and login share a limit of 5 requests per 15 minutes. Show the message of a `429`.

## Roles

| | Visitor / user | Author | Admin |
|---|---|---|---|
| Read approved articles | yes | yes | yes |
| Become an author: `PUT /users/me/upgrade-to-author` | user | | |
| Create articles | | yes | yes |
| Edit, delete | | own | all |
| Submit for review, withdraw waiting changes | | own | own |
| Approve, reject, manage users | | | yes |

Always send the token when there is one. The same read endpoints then include what that person may see. An unapproved article is a `404` for everyone else.

## Writing and publishing

`draft` → submit → `pending` → approve → `approved`, or reject → `rejected` → edit → submit again.

- `featured` is ignored when creating an article. Set it with an edit.
- `language` is a two-letter lowercase code, such as `en` or `de`. Without it, a new article is `en`. Use it for the `lang` attribute of the page.
- A slug that is already used is a `400` with the message `Duplicate value for field: slug`.
- `rejectionReason` says why an article was rejected.

## Editing an approved article

An author's edit does not go live. It waits for an admin while the original stays public.

**Author screen**

1. `PUT /articles/:id` answers `202`. The body is the **live** article plus `pendingChanges`. Show "waiting for review" and do not present the edit as published.
2. Open the article with `GET /articles/by-id/:id` and fill the edit form with `{ ...article, ...article.pendingChanges?.changes }`. Lists don't have the full text. Starting from the live values would take the waiting ones out again.
3. `200` without `pendingChanges` means nothing differs from the live version, so nothing is waiting.
4. `pendingChanges.status` is `pending` or `rejected`. If rejected, show `pendingChanges.rejectionReason`. Editing again resubmits it.
5. While it is `pending`, `DELETE /articles/:id/pending-changes` withdraws it.
6. `409` means that the article changed during the edit. Nothing was saved, so reload it.

An admin's edit answers `200` and is live immediately.

**Admin screen**

1. `GET /articles/admin/pending` lists everything to review, newest first. Use `order=asc` for oldest first.
2. The list leaves out the full text. Open an item with `GET /articles/by-id/:id` to review everything, **after** loading the list, so its `revision` is never newer than the text on screen.
3. `reviewType` is `new` or `changes`. For `changes`, compare the article's own fields (current) with `pendingChanges.changes` (proposed). Only changed fields are in there. In the list, `changes` is `{}` if only the text changed.
4. Keep the `revision` of the item on screen and send it with the decision:
   - `POST /articles/:id/approve` with `{ "revision": "..." }`
   - `POST /articles/:id/reject` with `{ "revision": "...", "reason": "10 to 500 characters" }`
5. `revision` is required for `changes`. For `new` it is optional, but **always send it**: without it, an admin can approve an edit they have not seen.
6. `409` means the author edited it, someone else reviewed it, or the new slug is taken. Show the message and reload the item.

## Lists

- Paginated lists return `{ data, pagination }`. `limit` is at most 100. `/articles/slugs`, `/articles/tags` and `/users` return plain arrays.
- No list has `markdown`, the full text. Get a single article for that.
- `readingMinutes` is how long an article takes to read. The API calculates it from the live text.
- Show `publishedAt` as the date of an article, not `createdAt`, which is when its draft was started. It never changes after the first approval and is `null` before.
- Public lists start with the most recently published, and `startDate` and `endDate` use that date. My articles, and a user's articles when read by that user or an admin, start with the newest `createdAt`.
- `GET /articles?language=en,de` only returns articles in those languages. It combines with the other filters.
- An unknown `sortBy` is not an error. It uses the default order.
- `author` is always there. If the account was deleted, it is `{ "name": "Former author" }` without an `_id`, so only link to the author's articles when there is an `_id`. Only admins can still edit or delete such an article.
- `email` of an author is only included for admins, and on responses to an author's own articles in the author endpoints. Do not rely on it elsewhere.
- `markdown` of a single article is returned as it was written. Sanitize the HTML you render from it.

## Request limits

| Requests | Limit per IP address |
|---|---|
| Reading: `GET` on `/articles`, `/articles/slugs`, `/articles/tags`, `/articles/user/:id`, `/articles/by-id/:id` and `/articles/:slug` | 1,000 per 15 minutes |
| Register and login, together | 5 per 15 minutes |
| Creating articles | 10 per hour |
| Role changes and deleting users, together | 3 per hour |
| Everything except reading, together | 100 per 15 minutes |

Reading has a limit of its own. A server that renders pages reads for all visitors from one address, so cache what it can reuse. Every limit answers with a `429` in the usual error format.

## Errors

Errors have a `message` that can be shown to the user. If `errors` is present, it lists `{ field, message }` for each invalid field. List items are named like `tags.0`.
