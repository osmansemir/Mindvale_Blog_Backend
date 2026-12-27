# shellcheck shell=bash disable=SC2154
section "Lists: filters"
# Otto's articles have words and tags that no other article uses
published "$OTHER" list-a '{"title":"Apple C++ (part 1)","tags":["fruit","c++"]}'
published "$OTHER" list-b '{"title":"Banana guide","language":"de","tags":["fruit"]}'
published "$OTHER" list-c '{"title":"Carrot guide","language":"tr","tags":["food & drink"],"description":"Nothing like an apple"}'
call PUT "/articles/$ARTICLE" "$ADMIN" '{"featured":true}'
MINE="author=$OTHER_ID"

list() { # list NAME QUERY EXPECTED_SLUGS [curl options for encoded values...]
  call GET "/articles?$MINE&order=asc&$2" "" "" -G "${@:4}"
  check "$1" 200 '[.data[].slug] == $s' --argjson s "$3"
}
list "by author" "" '["list-a","list-b","list-c"]'
list "search looks in titles and descriptions, ignoring case" "search=APPLE" '["list-a","list-c"]'
list "search treats special characters literally" "" '["list-a"]' --data-urlencode "search=C++ (part"
list "a search pattern matches nothing" "" '[]' --data-urlencode "search=.*"
list "one tag" "tags=fruit" '["list-a","list-b"]'
list "any of several tags" "" '["list-a","list-b","list-c"]' --data-urlencode "tags=fruit,food & drink"
list "repeated tags" "" '["list-a","list-c"]' --data-urlencode "tags=c++" --data-urlencode "tags=food & drink"
list "an unknown tag" "tags=missing" '[]'
list "one language" "language=de" '["list-b"]'
list "any of several languages" "language=en,de" '["list-a","list-b"]'
list "featured only" "featured=true" '["list-c"]'
list "filters combine" "tags=fruit&search=banana&language=en,de" '["list-b"]'
list "a date range around today" "startDate=2000-01-01&endDate=2999-01-01" '["list-a","list-b","list-c"]'
list "a date range in the past" "endDate=2000-01-01" '[]'
list "a date range in the future" "startDate=2999-01-01" '[]'
call GET "/articles?author=not-an-id"
check "an invalid author ID is refused" 400
call GET "/articles?startDate=not-a-date"
check "an invalid date is refused" 400

section "Lists: sorting"
list "by title, A to Z" "sortBy=title" '["list-a","list-b","list-c"]'
call GET "/articles?$MINE&sortBy=title&order=desc"
check "by title, Z to A" 200 '[.data[].slug] == ["list-c","list-b","list-a"]'
call GET "/articles?$MINE"
check "most recently published first by default" 200 \
  '[.data[].slug] == ["list-c","list-b","list-a"] and all(.data[]; .publishedAt != null)'
for sort in unknown '$bad' pendingChanges.changes.title; do
  call GET "/articles?$MINE&sortBy=$sort"
  check "sortBy=$sort uses the default order" 200 '[.data[].slug] == ["list-c","list-b","list-a"]'
done

section "Lists: pages"
call GET "/articles?$MINE&limit=2"
check "the first page" 200 \
  '(.data | length) == 2 and .pagination == {currentPage:1,totalPages:2,totalItems:3,itemsPerPage:2,hasNextPage:true,hasPrevPage:false,nextPage:2,prevPage:null}'
call GET "/articles?$MINE&limit=2&page=2"
check "the last page" 200 '(.data | length) == 1 and .pagination.hasNextPage == false and .pagination.prevPage == 1'
call GET "/articles?$MINE&page=99"
check "a page past the end is empty" 200 '.data == []'
call GET "/articles?limit=1000"
check "at most 100 items per page" 200 '.pagination.itemsPerPage == 100'
call GET "/articles?limit=abc&page=-1"
check "invalid page options use the defaults" 200 '.pagination.itemsPerPage == 10 and .pagination.currentPage == 1'

section "Other lists and reads"
call GET /articles/tags
check "tags are listed once each" 200 '(map(select(. == "fruit")) | length) == 1'
call GET /articles/my/articles
check "my articles needs a token" 401
call GET "/articles/my/articles?limit=100" "$AUTHOR"
check "my articles only has my own" 200 'all(.data[]; .author._id == $id)' --arg id "$AUTHOR_ID"
call GET "/articles/my/articles?status=draft&limit=100" "$AUTHOR"
check "my articles can be filtered by status" 200 '(.data | length) > 0 and all(.data[]; .status == "draft")'
call GET "/articles/user/$UNKNOWN_ID"
check "an unknown user has no articles" 200 '.data == []'
call GET /articles/user/not-an-id
check "an invalid user ID is refused" 400
call GET /articles/no-such-article
check "an unknown slug is not found" 404
call GET /articles/Not_A_Slug
check "an invalid slug is refused" 400
call GET "/articles/by-id/$UNKNOWN_ID"
check "an unknown ID is not found" 404
call GET /articles/by-id/not-an-id
check "an invalid ID is refused" 400
