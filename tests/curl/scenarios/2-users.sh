# shellcheck shell=bash disable=SC2154
section "Read users"
call GET /users "$ADMIN"
check "an admin can list all users, without passwords" 200 \
  'length >= 4 and all(has("password") | not)'
call GET "/users/$USER_ID" "$ADMIN"
check "an admin can read one user" 200 '.email == "user@example.com" and (has("password") | not)'
call GET "/users/$UNKNOWN_ID" "$ADMIN"
check "an unknown user is not found" 404
call GET /users/not-an-id "$ADMIN"
check "an invalid user ID is refused" 400

section "Only admins manage users"
for path in "GET /users" "GET /users/$USER_ID" "DELETE /users/$USER_ID" "PUT /users/$USER_ID/role"; do
  call ${path} "" '{"role":"admin"}'
  check "$path needs a token" 401
  call ${path} "$USER_TOKEN" '{"role":"admin"}'
  check "$path is refused for a user" 403
  call ${path} "$AUTHOR" '{"role":"admin"}'
  check "$path is refused for an author" 403
done

section "Change roles"
register "Rita Role" role@example.com
login role@example.com
ROLE=$TOKEN ROLE_ID=$ID
call POST /articles "$ROLE" "$(article by-a-user)"
check "a user cannot create articles" 403
call PUT /users/me/upgrade-to-author "$ROLE"
check "a user can become an author" 200 '.user.role == "author"'
call POST /articles "$ROLE" "$(article by-a-new-author)"
check "the new role applies to the same token" 201
call PUT /users/me/upgrade-to-author "$ROLE"
check "an author cannot upgrade again" 400
call PUT /users/me/upgrade-to-author
check "upgrading needs a token" 401
for role in admin user author; do
  call PUT "/users/$ROLE_ID/role" "$ADMIN" "{\"role\":\"$role\"}"
  check "an admin can make someone $role" 200 '.user.role == $r' --arg r "$role"
done
call PUT "/users/$ROLE_ID/role" "$ADMIN" '{"role":"owner"}'
check "an unknown role is refused" 400 '.errors[0].field == "role"'
call PUT "/users/$ROLE_ID/role" "$ADMIN" '{}'
check "a missing role is refused" 400
call PUT "/users/$ADMIN_ID/role" "$ADMIN" '{"role":"user"}'
check "admins cannot change their own role" 403
call PUT "/users/$UNKNOWN_ID/role" "$ADMIN" '{"role":"user"}'
check "changing the role of an unknown user is not found" 404
call PUT /users/not-an-id/role "$ADMIN" '{"role":"user"}'
check "changing a role with an invalid ID is refused" 400

section "Delete users"
call DELETE "/users/$ROLE_ID" "$ADMIN"
check "an admin can delete a user" 200
call GET /auth/me "$ROLE"
check "the deleted user's token stops working" 401
call DELETE "/users/$ROLE_ID" "$ADMIN"
check "deleting them again is not found" 404
call DELETE /users/not-an-id "$ADMIN"
check "deleting with an invalid ID is refused" 400

section "Articles of deleted users"
register "Dora Deleted" deleted@example.com author
login deleted@example.com
DELETED=$TOKEN DELETED_ID=$ID
draft "$DELETED" deleted-draft
DELETED_DRAFT=$ARTICLE
published "$DELETED" by-a-former-author '{"title":"Live title"}'
call PUT "/articles/$ARTICLE" "$DELETED" '{"title":"Waiting title"}'
call DELETE "/users/$DELETED_ID" "$ADMIN"
check "an admin can delete an author" 200
call GET /articles/by-a-former-author
check "their published article stays, under a former author" 200 '.title == "Live title" and .author == {name:"Former author"}'
call GET "/articles?limit=100"
check "also in lists" 200 '.data[] | select(.slug == "by-a-former-author") | .author == {name:"Former author"}'
call GET "/articles/by-id/$DELETED_DRAFT" "$ADMIN"
check "their draft is deleted" 404
call GET "/articles/by-id/$ARTICLE" "$ADMIN"
check "so are their waiting changes" 200 'has("pendingChanges") | not'
call PUT "/articles/$ARTICLE" "$ADMIN" '{"title":"By an admin"}'
check "an admin can still edit the article" 200 '.title == "By an admin" and .author == {name:"Former author"}'
call DELETE "/articles/$ARTICLE" "$ADMIN"
check "and delete it" 200
