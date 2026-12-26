# shellcheck shell=bash disable=SC2154
section "Register"
new_user() { jq -nc --argjson f "$1" --arg p "$PASSWORD" '{name: "New User", email: "new@example.com", password: $p} + $f'; }
credentials() { jq -nc --arg e "$1" --arg p "$2" '{email: $e, password: $p}'; }

call POST /auth/register "" "$(new_user '{}')"
check "a visitor can register" 201 '.message == "User registered successfully"'
call POST /auth/register "" "$(new_user '{"email":"NEW@example.com"}')"
check "an email can only be registered once, whatever its case" 400 '.message == "Email already registered"'
call POST /auth/register "" "$(new_user '{"email":"sneaky@example.com","role":"admin"}')"
check "nobody can register as an admin" 400 '.errors[0].field == "role"'
call POST /auth/register "" '{}'
check "missing fields are all reported" 400 '[.errors[].field] == ["name","email","password"]'
call POST /auth/register
check "a missing body is refused" 400
call POST /auth/register "" "$(new_user '{"name":5}')"
check "a name must be text" 400 '.errors[0].message == "Name must be a string"'
call POST /auth/register "" "$(new_user '{"name":"A"}')"
check "a name of 1 character is too short" 400 '.errors[0].field == "name"'
call POST /auth/register "" "$(new_user "{\"name\":\"$(repeat a 51)\"}")"
check "a name of 51 characters is too long" 400 '.errors[0].field == "name"'
call POST /auth/register "" "$(new_user '{"email":"not-an-email"}')"
check "an email needs a valid format" 400 '.errors[0].message == "Invalid email format"'
call POST /auth/register "" "$(new_user '{"password":"1234567"}')"
check "a password of 7 characters is too short" 400 '.errors[0].field == "password"'
call POST /auth/register "" "$(new_user "{\"password\":\"$(repeat a 73)\"}")"
check "a password of 73 bytes is too long" 400 '.errors[0].message == "Password must not exceed 72 bytes"'
call POST /auth/register "" "$(new_user "{\"email\":\"long@example.com\",\"password\":\"$PASSWORD$(repeat a 40)\"}")"
check "a password of 72 bytes is accepted" 201
call POST /auth/register "" "$(new_user '{"password":"          "}')"
check "a password cannot be only spaces" 400 '.errors[0].field == "password"'

section "Log in"
call POST /auth/login "" "$(credentials new@example.com "$PASSWORD")"
check "a user gets a token and their account, without the password" 200 \
  '(.token | length > 20) and .user.role == "user" and (.user | has("password") | not)'
call POST /auth/login "" "$(credentials NEW@Example.com "$PASSWORD")"
check "the case of the email does not matter" 200
call POST /auth/login "" '{"email":"new@example.com","password":"wrong-password"}'
check "a wrong password is refused" 400 '.message == "Invalid email or password"'
call POST /auth/login "" "$(credentials nobody@example.com "$PASSWORD")"
check "an unknown email gets the same answer" 400 '.message == "Invalid email or password"'
call POST /auth/login "" "$(credentials new@example.com " $PASSWORD ")"
check "spaces around a password are part of it" 400
call POST /auth/login "" '{"email":{"$ne":null},"password":{"$ne":null}}'
check "a query operator is not accepted as a login" 400 '.errors | length == 2'
call POST /auth/login "" '{}'
check "missing fields are reported" 400 '[.errors[].field] == ["email","password"]'

section "Tokens"
sign() { node -e 'console.log(require("jsonwebtoken").sign({id:process.argv[1]},process.argv[2],{expiresIn:process.argv[3]}))' "$@"; }
call GET /auth/me "$AUTHOR"
check "a user can read their own account" 200 \
  '.user.email == "author@example.com" and (.user | has("password") | not)'
call GET /auth/me
check "a missing token is refused" 401
call GET /auth/me not-a-token
check "a malformed token is refused" 401
call GET /auth/me "$(sign "$AUTHOR_ID" another-secret 1h)"
check "a token signed with another secret is refused" 401
call GET /auth/me "$(sign "$AUTHOR_ID" "$JWT_SECRET" -1s)"
check "an expired token is refused" 401 '.message | test("expired")'
call GET /auth/me "$(sign "$UNKNOWN_ID" "$JWT_SECRET" 1h)"
check "the token of a deleted user is refused" 401 '.message == "User no longer exists"'
