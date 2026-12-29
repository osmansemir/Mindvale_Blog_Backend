# shellcheck shell=bash disable=SC2154
section "Errors"
call GET /no-such-route
check "an unknown route is not found" 404 '.success == false and (.message | test("/api/no-such-route"))'
call PATCH /articles "$AUTHOR" '{}'
check "an unsupported method is not found" 404
call POST /auth/login "" '{"email":'
check "malformed JSON is refused" 400 '.success == false and (has("stack") | not)'
article too-big | jq -c --rawfile m <(head -c 600000 /dev/zero | tr '\0' a) '.markdown = $m' >"$WORK/big.json"
call POST /articles "$AUTHOR" "" -H "Content-Type: application/json" --data-binary "@$WORK/big.json"
check "a body over 512 KB is refused" 413

section "Headers"
call GET /articles "" "" -H "Origin: http://allowed.example"
check_header "an allowed website may read responses" '^access-control-allow-origin: http://allowed.example'
check_header "security headers are set" '^x-content-type-options: nosniff'
check_no_header "the framework is not revealed" '^x-powered-by'
call GET /articles "" "" -H "Origin: http://evil.example"
check_no_header "another website may not" '^access-control-allow-origin'

section "Create the first admin (pnpm make-admin)"
make_admin() { # make_admin NAME EXIT_CODE OUTPUT_PATTERN ARGUMENTS...
  LAST="make-admin ${*:4}"
  node scripts/makeAdmin.js "${@:4}" >"$WORK/out" 2>&1
  STATUS=$?
  jq -Rs . "$WORK/out" >"$BODY"
  check "$1" "$2" 'test($p)' --arg p "$3"
}
make_admin "an unknown email is an error" 1 "No user is registered" nobody@example.com
make_admin "an email is needed" 1 "Usage"
make_admin "an existing admin is left unchanged" 0 "already an admin" admin@example.com
make_admin "a registered user becomes an admin" 0 "is now an admin" user@example.com
call GET /users "$USER_TOKEN"
check "and can use admin endpoints right away" 200

section "Fill in fields of existing articles (pnpm fill-fields)"
LAST="fill-fields"
node scripts/fillFields.js >"$WORK/out" 2>&1
STATUS=$?
jq -Rs . "$WORK/out" >"$BODY"
check "new articles already have every field" 0 'test("up to date")'

section "Rate limits"
login author@example.com # On the server without limits
start_api limits-on      # The same database, with limits
for attempt in 1 2 3 4 5; do call POST /auth/login "" '{}'; done
check "the 5th login attempt is still answered" 400
call POST /auth/login "" '{}'
check "the 6th is refused" 429 '.message | test("15 minutes")'
call POST /auth/login "" '{}' -H "CF-Connecting-IP: 203.0.113.9"
check "a forged visitor address does not help" 429
for attempt in 1 2 3; do call PUT /users/me/upgrade-to-author "$AUTHOR"; done
check "the 3rd upgrade is still answered" 400
call PUT /users/me/upgrade-to-author "$AUTHOR"
check "the 4th is refused" 429
call DELETE "/users/$UNKNOWN_ID" "$ADMIN"
check "deleting users has a limit of its own, per admin" 404
for attempt in 1 2 3 4 5 6 7 8 9 10; do call POST /articles "$AUTHOR" '{}'; done
check "the 10th new article is still answered" 400
call POST /articles "$AUTHOR" '{}'
check "the 11th is refused" 429
for ((request = 24; request <= 100; request++)); do call GET /auth/me "$AUTHOR"; done
check "the 100th request is still answered" 200
call GET /auth/me "$AUTHOR"
check "the 101st is refused" 429
call GET /articles/slugs
check "reading articles still works" 200
curl -s -o /dev/null "$API/articles/slugs?request=[2-999]" # One curl for all of them
call GET /articles
check "up to the 1,000th time" 200
call GET /articles
check "the 1,001st is refused" 429 '.success == false and .statusCode == 429 and (.message | test("15 minutes"))'

start_api limits-on true # As on Render, where Cloudflare sets the address
for attempt in 1 2 3 4 5 6; do call POST /auth/login "" '{}' -H "CF-Connecting-IP: 203.0.113.1"; done
check "on Render, a visitor is limited" 429
call POST /auth/login "" '{}' -H "CF-Connecting-IP: 203.0.113.2"
check "while another visitor is not" 400
