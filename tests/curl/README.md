# Testing the API with curl

You need `curl`, `jq` and Node.js, and to have run `pnpm install`. Unless you add `--database`, everything here uses a temporary database that is deleted afterwards, never the `MONGO_URI` in your `.env`.

## Run every scenario

```sh
pnpm test:curl
```

This starts the real server and prints a line per check. It exits with an error if any check fails. To also see each curl command and its response:

```sh
SHOW=1 pnpm test:curl
```

| Scenarios | What they cover |
|---|---|
| `1-auth.sh` | Register, log in, tokens |
| `2-users.sh` | Reading, deleting and changing the role of users |
| `3-articles.sh` | Creating, editing and deleting articles, and every field rule |
| `4-review.sh` | Submit, approve, reject, and who sees unapproved articles |
| `5-queued-edits.sh` | Edits to approved articles: wait, approve, reject, withdraw |
| `6-lists.sh` | Search, filters, sorting, pages |
| `7-general.sh` | Errors, headers, creating an admin, filling in fields, rate limits |

Edits that race an approval are covered by `pnpm test`, which can send requests at the same moment.

### On a real database

```sh
pnpm test:curl --database
```

This runs the same scenarios on the `MONGO_URI` of the app, from the environment or `.env`. It only starts if the database has no articles. Afterwards, also when stopped with Ctrl+C, it deletes the articles and `@example.com` users it created and checks that all other users are unchanged. If the process is killed or loses its connection, that cleanup may not happen. While it runs, the test articles are visible to anyone using that database.

## Try it by hand

Start a temporary API with ready-made accounts and placeholder articles, and leave it running:

```sh
pnpm test:curl --serve
```

It prints `export` lines with the address, the password and a token for each account. Paste them into a second terminal, then run the commands below there. Rate limits are off on this server. Its port changes each time unless you set one, as in `PORT=5000 pnpm test:curl --serve`.

### Log in and use the token

```bash
curl -s "$API/auth/login" -H "Content-Type: application/json" \
  -d "{\"email\":\"author@example.com\",\"password\":\"$PASSWORD\"}" | jq

curl -s "$API/auth/me" -H "Authorization: Bearer $AUTHOR" | jq
```

### Publish an article

```bash
# Create a draft and keep its ID
ID=$(curl -s "$API/articles" -H "Authorization: Bearer $AUTHOR" -H "Content-Type: application/json" \
  -d '{"title":"My article","slug":"my-article","description":"A long enough description","markdown":"# Hello from curl"}' | jq -r ._id)

# Visitors cannot see it yet: 404
curl -s -o /dev/null -w '%{http_code}\n' "$API/articles/my-article"

# The author submits it
curl -s -X POST "$API/articles/$ID/submit" -H "Authorization: Bearer $AUTHOR" | jq .message

# The admin reads its revision in the review queue, and approves that version
REVISION=$(curl -s "$API/articles/admin/pending" -H "Authorization: Bearer $ADMIN" | jq -r --arg id "$ID" '.data[] | select(._id == $id) | .revision')
curl -s -X POST "$API/articles/$ID/approve" -H "Authorization: Bearer $ADMIN" -H "Content-Type: application/json" \
  -d "{\"revision\":\"$REVISION\"}" | jq .message

# Now it is public: 200
curl -s -o /dev/null -w '%{http_code}\n' "$API/articles/my-article"
```

### Edit it while it is live

```bash
# The edit waits for review: 202
curl -s -w '%{http_code}\n' -o /dev/null -X PUT "$API/articles/$ID" -H "Authorization: Bearer $AUTHOR" \
  -H "Content-Type: application/json" -d '{"title":"A better title"}'

# Visitors still get the original, the author also sees what is waiting
curl -s "$API/articles/my-article" | jq '{title, pendingChanges}'
curl -s "$API/articles/my-article" -H "Authorization: Bearer $AUTHOR" | jq '{title, pendingChanges}'

# The admin rejects it with a reason
REVISION=$(curl -s "$API/articles/admin/pending" -H "Authorization: Bearer $ADMIN" | jq -r --arg id "$ID" '.data[] | select(._id == $id) | .revision')
curl -s -X POST "$API/articles/$ID/reject" -H "Authorization: Bearer $ADMIN" -H "Content-Type: application/json" \
  -d "{\"revision\":\"$REVISION\",\"reason\":\"Please keep the old title\"}" | jq .message
```

### Check that something is refused

```bash
# No token: 401
curl -s -X POST "$API/articles" | jq
# Another author: 403
curl -s -X DELETE "$API/articles/$ID" -H "Authorization: Bearer $OTHER" | jq
```

### Useful curl options

- `-X PUT`: the method. With `-d` the default is `POST`, otherwise `GET`
- `-H`: a header, such as the token
- `-d`: the body
- `-i`: also show the status and response headers
- `-s -o /dev/null -w '%{http_code}\n'`: show only the status

## Add a scenario

Add two lines to a file in `scenarios/`: `call` sends the request, and `check` tests the status and, optionally, the body with a `jq` condition.

```sh
call GET /articles/my-article "$AUTHOR"
check "the author can read it" 200 '.title == "My article"'
```
