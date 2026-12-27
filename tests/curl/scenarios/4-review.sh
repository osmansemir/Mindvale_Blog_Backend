# shellcheck shell=bash disable=SC2154
section "Submit for review"
draft "$AUTHOR" review-me
call POST "/articles/$ARTICLE/approve" "$ADMIN"
check "a draft cannot be approved" 400
call POST "/articles/$ARTICLE/reject" "$ADMIN" '{"reason":"Please add more details"}'
check "a draft cannot be rejected" 400
call POST "/articles/$ARTICLE/submit"
check "submitting needs a token" 401
call POST "/articles/$ARTICLE/submit" "$USER_TOKEN"
check "a user cannot submit" 403
call POST "/articles/$ARTICLE/submit" "$OTHER"
check "another author cannot submit it" 403
call POST "/articles/$ARTICLE/submit" "$ADMIN"
check "not even an admin can submit someone else's draft" 403
call POST "/articles/$ARTICLE/submit" "$AUTHOR"
check "the author can submit it" 200 '.article.status == "pending" and .article.submittedAt != null'
call POST "/articles/$ARTICLE/submit" "$AUTHOR"
check "it cannot be submitted twice" 400
call POST "/articles/$UNKNOWN_ID/submit" "$AUTHOR"
check "submitting an unknown article is not found" 404
call POST /articles/not-an-id/submit "$AUTHOR"
check "submitting with an invalid ID is refused" 400

section "Who sees unapproved articles"
for path in "/articles/by-id/$ARTICLE" /articles/review-me; do
  call GET "$path"
  check "$path is hidden from visitors" 404
  call GET "$path" "$OTHER"
  check "$path is hidden from other authors" 404
  call GET "$path" "$AUTHOR"
  check "$path is visible to its author" 200
  call GET "$path" "$ADMIN"
  check "$path is visible to admins" 200
done
call GET "/articles?limit=100"
check "the main list leaves it out" 200 '[.data[].slug] | index("review-me") == null'
call GET "/articles?limit=100&status=pending" "$AUTHOR"
check "only admins can filter the main list by status" 200 'all(.data[]; .status == "approved")'
call GET "/articles?limit=100&status=pending" "$ADMIN"
check "an admin can" 200 '[.data[].slug] | index("review-me") != null'
call GET /articles/slugs
check "the slug list leaves it out" 200 '[.[].slug] | index("review-me") == null'
call GET "/articles/user/$AUTHOR_ID?limit=100"
check "the author's public list leaves it out" 200 'all(.data[]; .status == "approved")'
call GET "/articles/user/$AUTHOR_ID?limit=100" "$AUTHOR"
check "the author's own view of it does not" 200 '[.data[].slug] | index("review-me") != null'

section "Review queue"
for token in "" "$USER_TOKEN" "$AUTHOR"; do
  call GET /articles/admin/pending "$token"
  check "only admins can read it" "$([ -z "$token" ] && echo 401 || echo 403)"
done
call GET "/articles/admin/pending?limit=100" "$ADMIN"
check "it marks new articles and gives their revision" 200 \
  '.data[] | select(.slug == "review-me") | .reviewType == "new" and (.revision | length > 0)'

section "Reject and resubmit"
get_revision
call POST "/articles/$ARTICLE/reject" "$AUTHOR" "$(reject_body)"
check "an author cannot reject" 403
call POST "/articles/$ARTICLE/reject" "" "$(reject_body)"
check "rejecting needs a token" 401
call POST "/articles/$ARTICLE/reject" "$ADMIN" '{}'
check "a reason is needed" 400 '.errors[0].message == "Rejection reason is required"'
call POST "/articles/$ARTICLE/reject" "$ADMIN" '{"reason":"Too short"}'
check "a reason of 9 characters is too short" 400
call POST "/articles/$ARTICLE/reject" "$ADMIN" "{\"reason\":\"$(repeat a 501)\"}"
check "a reason of 501 characters is too long" 400
call POST "/articles/$ARTICLE/reject" "$ADMIN" "$(reject_body)"
check "an admin can reject it with a reason" 200 \
  '.article.status == "rejected" and .article.reviewedBy.email == "admin@example.com"'
call GET "/articles/my/articles?status=rejected" "$AUTHOR"
check "the author sees the reason, but not the reviewer's email" 200 \
  '.data[0].rejectionReason == "Please add more details" and .data[0].reviewedBy.name == "Adam Admin" and (.data[0].reviewedBy | has("email") | not)'
call POST "/articles/$ARTICLE/submit" "$AUTHOR"
check "the author can resubmit, which clears the reason" 200 \
  '.article.status == "pending" and .article.rejectionReason == null and .article.publishedAt == null'

section "Approve"
get_revision
call PUT "/articles/$ARTICLE" "$AUTHOR" '{"title":"Edited during the review"}'
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "an outdated revision cannot be approved" 409
call POST "/articles/$ARTICLE/reject" "$ADMIN" "$(reject_body)"
check "or rejected" 409
call POST "/articles/$ARTICLE/approve" "$ADMIN" '{"revision":""}'
check "an empty revision is refused" 400
get_revision
call POST "/articles/$ARTICLE/approve" "$AUTHOR" "$(review_body)"
check "an author cannot approve" 403
call POST "/articles/$ARTICLE/approve" "" "$(review_body)"
check "approving needs a token" 401
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "an admin can approve the latest one" 200 \
  '.article.status == "approved" and .article.title == "Edited during the review"'
check "which sets the publish date" 200 '.article.publishedAt != null'
call GET /articles/review-me
check "it is public, without the author's email" 200 '.author.name == "Anna Author" and (.author | has("email") | not)'
call GET /articles/review-me "$ADMIN"
check "admins do see the author's email" 200 '.author.email == "author@example.com"'
call POST "/articles/$ARTICLE/approve" "$ADMIN" "$(review_body)"
check "it cannot be approved twice" 400
call POST "/articles/$ARTICLE/submit" "$AUTHOR"
check "an approved article cannot be submitted" 400
pending "$AUTHOR" without-revision
call POST "/articles/$ARTICLE/approve" "$ADMIN"
check "the revision is optional for new articles" 200
call POST "/articles/$UNKNOWN_ID/approve" "$ADMIN"
check "approving an unknown article is not found" 404
call POST "/articles/$UNKNOWN_ID/reject" "$ADMIN" '{"reason":"Please add more details"}'
check "rejecting an unknown article is not found" 404
call POST /articles/not-an-id/approve "$ADMIN"
check "approving with an invalid ID is refused" 400
