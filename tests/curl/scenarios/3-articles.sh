# shellcheck shell=bash disable=SC2154
section "Create articles"
call POST /articles "$AUTHOR" "$(article first-article '{"tags":["node","api"]}')"
check "an author's article starts as a draft" 201 \
  '.status == "draft" and .author._id == $id and .tags == ["node","api"] and .language == "en"' --arg id "$AUTHOR_ID"
DRAFT=$(value ._id)
call POST /articles "$ADMIN" "$(article by-an-admin)"
check "an admin can create one too" 201 '.status == "draft"'
call POST /articles "" "$(article no-token)"
check "a token is needed" 401
call POST /articles "$AUTHOR" "$(article first-article)"
check "a slug can only be used once" 400 '.message | test("slug")'
call POST /articles "$AUTHOR" "$(article forced '{"status":"approved","author":"507f1f77bcf86cd799439011","reviewedBy":"507f1f77bcf86cd799439011"}')"
check "status, author and reviewer cannot be set" 201 \
  '.status == "draft" and .author._id == $id and .reviewedBy == null' --arg id "$AUTHOR_ID"
call POST /articles "$AUTHOR" '{}'
check "missing fields are all reported" 400 '[.errors[].field] == ["title","slug","description","markdown"]'

refused() { # refused NAME FIELD JSON
  call POST /articles "$AUTHOR" "$(article invalid-article "$3")"
  check "$1" 400 '.errors[0].field | startswith($f)' --arg f "$2"
}
refused "a title of 2 characters is too short" title '{"title":"Hi"}'
refused "a title of 201 characters is too long" title "{\"title\":\"$(repeat a 201)\"}"
refused "a title must be text" title '{"title":5}'
refused "a slug of 2 characters is too short" slug '{"slug":"ab"}'
refused "a slug of 201 characters is too long" slug "{\"slug\":\"$(repeat a 201)\"}"
refused "a slug cannot have capitals" slug '{"slug":"My-Slug"}'
refused "a slug cannot have spaces" slug '{"slug":"my slug"}'
refused "a slug cannot have double hyphens" slug '{"slug":"my--slug"}'
refused "a description of 9 characters is too short" description '{"description":"Too short"}'
refused "a description of 501 characters is too long" description "{\"description\":\"$(repeat a 501)\"}"
refused "markdown of 9 characters is too short" markdown '{"markdown":"Too short"}'
refused "tags must be a list" tags '{"tags":"node"}'
refused "a tag cannot be empty" tags '{"tags":[""]}'
refused "a tag of 31 characters is too long" tags "{\"tags\":[\"$(repeat a 31)\"]}"
refused "11 tags are too many" tags '{"tags":["1","2","3","4","5","6","7","8","9","10","11"]}'
refused "a language must be a two-letter code" language '{"language":"english"}'
refused "a language must be lowercase" language '{"language":"DE"}'
refused "featured must be true or false" featured '{"featured":"yes"}'
article too-long | jq -c --rawfile m <(repeat a 100001) '.markdown = $m' >"$WORK/long.json"
call POST /articles "$AUTHOR" "" -H "Content-Type: application/json" --data-binary "@$WORK/long.json"
check "markdown of 100,001 characters is too long" 400 '.errors[0].field == "markdown"'

call POST /articles "$ADMIN" "$(article long-read "{\"markdown\":\"$(repeat 'word ' 201)\",\"readingMinutes\":50}")"
check "the reading time is calculated from the text" 201 '.readingMinutes == 2'

call POST /articles "$AUTHOR" "$(article in-german '{"language":"de"}')"
check "the author can choose the language" 201 '.language == "de"'

section "Edit drafts"
call PUT "/articles/$DRAFT" "$AUTHOR" '{"title":"Edited title"}'
check "an author can edit their draft directly" 200 '.title == "Edited title" and .status == "draft"'
call PUT "/articles/$DRAFT" "$ADMIN" '{"featured":true}'
check "an admin can edit any article" 200 '.featured == true and .title == "Edited title"'
call PUT "/articles/$DRAFT" "$OTHER" '{"title":"Not yours"}'
check "another author cannot edit it" 403
call PUT "/articles/$DRAFT" "$USER_TOKEN" '{"title":"Not yours"}'
check "a user cannot edit it" 403
call PUT "/articles/$DRAFT" "" '{"title":"Not yours"}'
check "editing needs a token" 401
call PUT "/articles/$DRAFT" "$AUTHOR" '{"title":"Kept","status":"approved","author":"507f1f77bcf86cd799439011","$set":{"status":"approved"}}'
check "an edit cannot change protected fields" 200 \
  '.title == "Kept" and .status == "draft" and .author._id == $id' --arg id "$AUTHOR_ID"
call PUT "/articles/$DRAFT" "$AUTHOR" '{"status":"approved"}'
check "an edit with only protected fields is refused" 400
call PUT "/articles/$DRAFT" "$AUTHOR" '{}'
check "an empty edit is refused" 400
call PUT "/articles/$DRAFT" "$AUTHOR" '{"title":"Hi"}'
check "an edit follows the same rules as a new article" 400 '.errors[0].field == "title"'
call PUT "/articles/$DRAFT" "$AUTHOR" '{"slug":"by-an-admin"}'
check "an edit cannot take another article's slug" 400
call PUT "/articles/$UNKNOWN_ID" "$AUTHOR" '{"title":"Nothing here"}'
check "editing an unknown article is not found" 404
call PUT /articles/not-an-id "$AUTHOR" '{"title":"Nothing here"}'
check "editing with an invalid ID is refused" 400

section "Delete articles"
draft "$AUTHOR" to-delete
call DELETE "/articles/$ARTICLE"
check "deleting needs a token" 401
call DELETE "/articles/$ARTICLE" "$OTHER"
check "another author cannot delete it" 403
call DELETE "/articles/$ARTICLE" "$AUTHOR"
check "an author can delete their article" 200
call GET "/articles/by-id/$ARTICLE" "$AUTHOR"
check "it is gone" 404
call DELETE "/articles/$ARTICLE" "$AUTHOR"
check "deleting it again is not found" 404
call DELETE /articles/not-an-id "$AUTHOR"
check "deleting with an invalid ID is refused" 400
draft "$AUTHOR" deleted-by-admin
call DELETE "/articles/$ARTICLE" "$ADMIN"
check "an admin can delete any article" 200
published "$AUTHOR" published-to-delete
call DELETE "/articles/$ARTICLE" "$AUTHOR"
check "an author cannot delete a published article" 403
call DELETE "/articles/$ARTICLE" "$ADMIN"
check "an admin can" 200

section "Old paths"
call PUT "/articles/edit/$DRAFT" "$AUTHOR" '{"title":"Old path"}'
check "the old path for editing is gone" 404
call DELETE "/articles/delete/$DRAFT" "$AUTHOR"
check "the old path for deleting is gone" 404
