#!/usr/bin/env bash
# Test every API endpoint with curl, against a temporary database and server.
#
#   pnpm test:curl            Run all scenarios
#   SHOW=1 pnpm test:curl     Also print every curl command and its response
#   pnpm test:curl --serve    Only start the temporary API, to try curl by hand or
#                             to build a frontend. PORT=5000 sets its port.
#   pnpm test:curl --database Use the MONGO_URI of the app instead. The database may
#                             have users but no articles. Test data is deleted.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

for tool in curl jq node; do
  command -v "$tool" >/dev/null || { echo "Please install $tool first"; exit 1; }
done

WORK=$(mktemp -d)
PIDS=()
CLEAN_DATABASE=""
stop_all() {
  local code=$?
  trap - EXIT
  trap '' INT TERM # Finish cleaning up even if interrupted again
  [ ${#PIDS[@]} -gt 0 ] && kill "${PIDS[@]}" 2>/dev/null
  wait 2>/dev/null
  if [ -n "$CLEAN_DATABASE" ]; then
    # shellcheck disable=SC2046
    node tests/curl/database.js clean "$WORK/users" $(sort -u "$WORK/ids" 2>/dev/null) || code=1
  fi
  rm -rf "$WORK"
  exit "$code"
}
trap stop_all EXIT
trap 'exit 130' INT TERM

# Random, so nobody else can use the accounts and tokens of the tests
random() { node -e 'console.log(require("crypto").randomBytes(16).toString("hex"))'; }
JWT_SECRET=$(random)
export JWT_SECRET
export ALLOWED_ORIGINS="http://allowed.example,http://localhost:3000,http://localhost:5173"
PASSWORD=$(random)

# --- Starting the API --------------------------------------------------------

if [ "${1:-}" = "--database" ]; then
  if [ -z "${MONGO_URI:-}" ]; then
    MONGO_URI=$(node -e 'require("dotenv").config({quiet:true});console.log(process.env.MONGO_URI??"")')
  fi
  [ -n "$MONGO_URI" ] || { echo "MONGO_URI is not set"; exit 1; }
  export MONGO_URI
  node tests/curl/database.js check "$WORK/users" || exit 1
  CLEAN_DATABASE=yes
else
  # Always set MONGO_URI here, so .env cannot point the tests at a real database
  node tests/curl/startMongo.js "$WORK/uri" >"$WORK/mongo.log" 2>&1 &
  PIDS+=($!)
  for _ in $(seq 1200); do # The first run may have to download MongoDB
    [ -s "$WORK/uri" ] && break
    kill -0 "${PIDS[0]}" 2>/dev/null || break
    sleep 0.1
  done
  [ -s "$WORK/uri" ] || { echo "The database did not start"; cat "$WORK/mongo.log"; exit 1; }
  MONGO_URI=$(cat "$WORK/uri")
  export MONGO_URI
fi

# start_api NODE_ENV [RENDER]: sets API to the address of a new server.
# Rate limits are off when NODE_ENV is "test".
start_api() {
  local port
  port=${FIXED_PORT:-}
  [ -n "$port" ] || port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  NODE_ENV=$1 RENDER=${2:-} PORT=$port node server.js >"$WORK/api-$port.log" 2>&1 &
  PIDS+=($!)
  API="http://127.0.0.1:$port/api"
  curl -s -o /dev/null --retry 50 --retry-delay 0 --retry-max-time 20 \
    --retry-connrefused "http://127.0.0.1:$port/" ||
    { echo "The API did not start"; cat "$WORK/api-$port.log"; exit 1; }
}

# --- Helpers -----------------------------------------------------------------

PASSED=0
FAILED=0
STATUS=""
BODY="$WORK/body"
HEADERS="$WORK/headers"
LAST=""

section() { printf '\n\033[1m%s\033[0m\n' "$1"; }

# call METHOD PATH [TOKEN] [JSON] [extra curl options...]
call() {
  local method=$1 path=$2 token=${3:-} json=${4:-}
  local args=(-sS -g -X "$method" "$API$path")
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  [ -n "$json" ] && args+=(-H "Content-Type: application/json" -d "$json")
  args+=("${@:5}")
  LAST="$method $path"
  : >"$BODY"
  STATUS=$(curl "${args[@]}" -o "$BODY" -D "$HEADERS" -w '%{http_code}')
  if [ -n "${SHOW:-}" ]; then
    printf '\n$ curl'; printf ' %q' "${args[@]:2}"; printf '\n%s ' "$STATUS"
    head -c 1500 "$BODY"; echo
  fi
}

# check NAME STATUS [JQ_CONDITION] [jq options...]: check the last response
check() {
  local name=$1 expected=$2 condition=${3:-true}
  if [ "$STATUS" = "$expected" ] &&
    jq -e "${@:4}" "$condition" "$BODY" >/dev/null 2>&1; then
    PASSED=$((PASSED + 1))
    printf '  \033[32m✔\033[0m %s\n' "$name"
  else
    FAILED=$((FAILED + 1))
    printf '  \033[31m✖ %s\033[0m\n' "$name"
    printf '      %s: expected %s and %s\n' "$LAST" "$expected" "$condition"
    printf '      got %s %s\n' "$STATUS" "$(head -c 600 "$BODY")"
  fi
}

# check_header NAME PATTERN / check_no_header NAME PATTERN
check_header() {
  if grep -qiE "$2" "$HEADERS"; then STATUS=ok; else STATUS="missing"; fi
  echo '{}' >"$BODY"; check "$1" ok
}
check_no_header() {
  if grep -qiE "$2" "$HEADERS"; then STATUS="present"; else STATUS=ok; fi
  echo '{}' >"$BODY"; check "$1" ok
}

value() { jq -r "$1" "$BODY"; }
repeat() { printf "%.0s$1" $(seq "$2"); }

# register NAME EMAIL [ROLE] / login EMAIL: sets TOKEN and ID
register() {
  call POST /auth/register "" "$(jq -nc --arg n "$1" --arg e "$2" --arg p "$PASSWORD" --arg r "${3:-user}" \
    '{name: $n, email: $e, password: $p, role: $r}')"
  [ "$STATUS" = 201 ] || { echo "Could not register $2"; cat "$BODY"; exit 1; }
}
login() {
  call POST /auth/login "" "$(jq -nc --arg e "$1" --arg p "$PASSWORD" '{email: $e, password: $p}')"
  [ "$STATUS" = 200 ] || { echo "Could not log in as $1"; cat "$BODY"; exit 1; }
  TOKEN=$(value .token)
  ID=$(value .user.id)
  echo "$ID" >>"$WORK/ids" # Test users that are deleted leave their articles behind
}

# article SLUG [JSON]: the body of a valid article, with fields overridden
article() {
  local fields=${2:-}
  jq -nc --arg s "$1" --argjson f "${fields:-"{}"}" \
    '{title: ("Title of " + $s), slug: $s, description: "A long enough description",
      markdown: "# Some markdown content"} + $f'
}
# draft TOKEN SLUG [JSON] / pending ... / published ...: sets ARTICLE to its ID
draft() {
  call POST /articles "$1" "$(article "$2" "${3:-}")"
  [ "$STATUS" = 201 ] || { echo "Could not create $2"; cat "$BODY"; exit 1; }
  ARTICLE=$(value ._id)
}
pending() { draft "$@"; call POST "/articles/$ARTICLE/submit" "$1"; }
published() { pending "$@"; call POST "/articles/$ARTICLE/approve" "$ADMIN"; }

# Sets REVISION to the version of ARTICLE that is in the review queue
get_revision() {
  call GET "/articles/admin/pending?limit=100" "$ADMIN"
  REVISION=$(jq -r --arg id "$ARTICLE" '.data[] | select(._id == $id) | .revision' "$BODY")
}
review_body() { jq -nc --arg v "$REVISION" '{revision: $v}'; }
reject_body() { jq -nc --arg v "$REVISION" '{revision: $v, reason: "Please add more details"}'; }

create_accounts() {
  register "Adam Admin" admin@example.com
  node scripts/makeAdmin.js admin@example.com >"$WORK/make-admin.log" 2>&1 ||
    { cat "$WORK/make-admin.log"; exit 1; }
  login admin@example.com; ADMIN=$TOKEN ADMIN_ID=$ID
  register "Anna Author" author@example.com author
  login author@example.com; AUTHOR=$TOKEN AUTHOR_ID=$ID
  register "Otto Other" other@example.com author
  login other@example.com; OTHER=$TOKEN OTHER_ID=$ID
  register "Uma User" user@example.com
  login user@example.com; USER_TOKEN=$TOKEN USER_ID=$ID
}

# --- Run ---------------------------------------------------------------------

FIXED_PORT=""
[ "${1:-}" = "--serve" ] && FIXED_PORT=${PORT:-}
start_api test
create_accounts

if [ "${1:-}" = "--serve" ]; then
  node scripts/placeholders.js add >"$WORK/placeholders.log" 2>&1 ||
    { cat "$WORK/placeholders.log"; exit 1; }
  cat <<TEXT
The temporary API is running. Paste this into another terminal:

export API=$API
export ADMIN=$ADMIN
export AUTHOR=$AUTHOR
export OTHER=$OTHER
export USER_TOKEN=$USER_TOKEN
export PASSWORD=$PASSWORD

Accounts: admin@, author@, other@ and user@example.com
It has placeholder articles in every status, and allows http://localhost:3000 and :5173.
Press Ctrl+C to stop it and delete its data.
TEXT
  wait "${PIDS[1]}"
  exit 0
fi

UNKNOWN_ID=507f1f77bcf86cd799439011
for scenarios in tests/curl/scenarios/*.sh; do
  # shellcheck source=/dev/null
  . "$scenarios"
done

printf '\n%s passed, %s failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
