# shellcheck shell=bash disable=SC2154
section "Edit an approved article"
published "$AUTHOR" live-article '{"title":"Original title","tags":["original"]}'
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"title":"Original title"}'
check "an edit that changes nothing does not wait" 200 'has("pendingChanges") | not'
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"title":"Secret title","slug":"secret-slug"}'
check "an author's edit waits, and the reply says so" 202 \
  '.title == "Original title" and .pendingChanges.status == "pending" and .pendingChanges.changes == {title:"Secret title",slug:"secret-slug"}'
for path in "/articles/by-id/$ARTICLE" /articles/live-article "/articles?limit=100" \
  "/articles/user/$AUTHOR_ID?limit=100" /articles/slugs /articles/tags; do
  call GET "$path"
  check "$path shows visitors no trace of it" 200 '(tostring | test("(?i)secret|pendingChanges") | not)'
  call GET "$path" "$OTHER"
  check "$path shows other authors none either" 200 '(tostring | test("(?i)secret|pendingChanges") | not)'
done
call GET /articles/secret-slug
check "the new slug does not work yet" 404
for path in "/articles/by-id/$ARTICLE" /articles/live-article; do
  call GET "$path" "$AUTHOR"
  check "$path shows the author the waiting changes" 200 '.pendingChanges.changes.title == "Secret title"'
  call GET "$path" "$ADMIN"
  check "$path shows them to admins" 200 '.pendingChanges.changes.title == "Secret title"'
done
call GET "/articles/my/articles?limit=100" "$AUTHOR"
check "the author's own list shows them" 200 '.data[] | select(.slug == "live-article") | .pendingChanges.changes.title == "Secret title"'
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"tags":["changed"]}'
check "editing again adds to the same changes" 202 '.pendingChanges.changes | keys == ["slug","tags","title"]'
call PUT "/articles/$ARTICLE" "$OTHER" '{"title":"Not yours"}'
check "another author cannot edit it" 403
call GET "/articles/admin/pending?limit=100" "$ADMIN"
check "the queue shows current and proposed values" 200 \
  '.data[] | select(.slug == "live-article") | .reviewType == "changes" and .title == "Original title" and .pendingChanges.changes.title == "Secret title"'

call PUT "/articles/$ARTICLE" "$AUTHOR" '{"markdown":"A waiting full text"}'
for path in "/articles/admin/pending?limit=100" "/articles?limit=100"; do
  call GET "$path" "$ADMIN"
  check "$path leaves out the full text" 200 'tostring | test("markdown|full text") | not'
done
for path in "/articles/my/articles?limit=100" "/articles/user/$AUTHOR_ID?limit=100"; do
  call GET "$path" "$AUTHOR"
  check "$path leaves it out too" 200 'tostring | test("markdown|full text") | not'
done
call GET "/articles/by-id/$ARTICLE" "$ADMIN"
check "an admin can open the article to review the whole text" 200 \
  '.markdown == "# Some markdown content" and .pendingChanges.changes.markdown == "A waiting full text"'

section "Approve waiting changes"
get_revision
call POST "/articles/$ARTICLE/approve" "$ADMIN"
check "the revision is required" 400
call POST "/articles/$ARTICLE/approve" "$AUTHOR" "$(review_body)"
check "the author cannot approve them" 403
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"title":"Newer title"}'
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "an outdated revision is refused" 409
call GET /articles/live-article
check "and the live article is unchanged" 200 '.title == "Original title"'
call PUT "/articles/$ARTICLE" "$ADMIN" '{"featured":true}'
check "an admin's edit goes live immediately" 200 '.featured == true and .title == "Original title"'
get_revision
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "the latest revision can be approved" 200 '.article.title == "Newer title" and (.article | has("pendingChanges") | not)'
call GET /articles/secret-slug
check "the changes are live, next to the admin's edit" 200 \
  '.title == "Newer title" and .tags == ["changed"] and .featured == true'
call GET /articles/live-article
check "the old slug is gone" 404
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "they cannot be approved twice" 400

section "Slug taken while waiting"
published "$AUTHOR" slug-owner
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"slug":"wanted-slug"}'
WAITING=$ARTICLE
draft "$OTHER" wanted-slug
ARTICLE=$WAITING
get_revision
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "approving is refused with a clear message" 409 '.message | test("wanted-slug")'
call GET /articles/slug-owner "$AUTHOR"
check "the live article and the changes are unchanged" 200 '.pendingChanges.changes.slug == "wanted-slug"'

section "Reject waiting changes"
call POST "/articles/$ARTICLE/reject" "$ADMIN" '{"reason":"Please add more details"}'
check "the revision is required" 400
call POST "/articles/$ARTICLE/reject" "$ADMIN" "$(review_body)"
check "a reason is required" 400
call POST "/articles/$ARTICLE/reject" "$ADMIN" "$(reject_body)"
check "an admin can reject them" 200 '.article.status == "approved" and .article.pendingChanges.status == "rejected"'
call GET /articles/slug-owner
check "the live article stays public, without a trace" 200 'has("pendingChanges") | not'
call GET /articles/slug-owner "$AUTHOR"
check "the author sees the changes and the reason, not the reviewer's email" 200 \
  '.pendingChanges.rejectionReason == "Please add more details" and .pendingChanges.changes.slug == "wanted-slug" and (.pendingChanges.reviewedBy | has("email") | not)'
call GET "/articles/admin/pending?limit=100" "$ADMIN"
check "they leave the queue" 200 '[.data[].slug] | index("slug-owner") == null'
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "rejected changes cannot be approved" 400
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"slug":"free-slug"}'
check "editing again puts them back in the queue, without the reason" 202 \
  '.pendingChanges.status == "pending" and (.pendingChanges | has("rejectionReason") | not)'

section "Withdraw waiting changes"
call DELETE "/articles/$ARTICLE/pending-changes"
check "a token is needed" 401
call DELETE "/articles/$ARTICLE/pending-changes" "$USER_TOKEN"
check "a user cannot withdraw them" 403
call DELETE "/articles/$ARTICLE/pending-changes" "$OTHER"
check "another author cannot withdraw them" 403
call DELETE "/articles/$ARTICLE/pending-changes" "$ADMIN"
check "an admin cannot withdraw them either" 403
call DELETE "/articles/$ARTICLE/pending-changes" "$AUTHOR"
check "the author can" 200 '.article | has("pendingChanges") | not'
call DELETE "/articles/$ARTICLE/pending-changes" "$AUTHOR"
check "there is nothing left to withdraw" 400
call DELETE "/articles/$UNKNOWN_ID/pending-changes" "$AUTHOR"
check "an unknown article is not found" 404
call DELETE /articles/not-an-id/pending-changes "$AUTHOR"
check "an invalid ID is refused" 400
