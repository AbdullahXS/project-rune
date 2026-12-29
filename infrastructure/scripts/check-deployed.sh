#!/bin/sh
# Looks at a running server from outside, as a browser would: the page at "/", Studio, the API, and a
# website that is published and then read at its own address. It leaves an account and a project behind,
# so it is for a server made for the purpose (the workflow), never for one in use.
#
#   check-deployed.sh http://localhost https://sites.localhost:8443 [certificate authority file]
set -eu
app=$1 sites=$2 authority=${3:-}
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
get() { curl -fsS --max-time 30 ${authority:+--cacert "$authority"} "$@"; }
fail() { echo "FAILED: $*" >&2; exit 1; }
# The value of a header, the last one that was sent.
header() { tr -d '\r' < "$folder/headers" | sed -n "s/^$1: //Ip" | tail -1; }
field() { python3 -c 'import json, sys
value = json.load(sys.stdin)
for key in sys.argv[1].split("."): value = value[key]
print(value)' "$1"; }

echo "- the page at /, and Studio"
get "$app/" -D "$folder/headers" | grep -q '/site/' || fail "the page at / is not there"
case "$(header permissions-policy)" in *"microphone=()"*) ;; *) fail "/ may use the microphone" ;; esac
get "$app/studio" -D "$folder/headers" | grep -q 'id="root"' || fail "Studio is not there"
case "$(header permissions-policy)" in *"microphone=(self)"*) ;; *) fail "Studio cannot record a voice" ;; esac
[ -z "$(header server)" ] || fail "the server says what it is"
[ -n "$(header content-security-policy)" ] || fail "Studio has no content policy"
get "$app/extension-frame.html" -D "$folder/headers" -o /dev/null
case "$(header permissions-policy)" in *"microphone=()"*) ;; *) fail "extensions may use the microphone" ;; esac
case "$(header content-security-policy)" in "sandbox allow-scripts;"*) ;; *) fail "extensions are not confined" ;; esac
# Emailed links point at "/"; this script carries them to /studio.
get "$app/site/forward.js" -D "$folder/headers" | grep -q '/studio' || fail "emailed links lead nowhere"
[ "$(header cache-control)" = no-cache ] || fail "forward.js would be kept"

echo "- the API"
get "$app/api/health/ready" > /dev/null
post() { path=$1; shift; get -H 'Content-Type: application/json' -H 'X-Rune-CSRF: 1' "$@" "$app/api$path"; }
signin='"email":"smoke@example.com","password":"correct-horse-battery"'
post /auth/register -D "$folder/headers" -o /dev/null -d "{$signin,\"display_name\":\"Smoke\"}"
header set-cookie | grep -qi 'path=/api/auth' || fail "the refresh cookie has the wrong path"
token=$(post /auth/login -d "{$signin,\"client\":\"desktop\"}" | field access_token)
[ -n "$token" ] || fail "no sign-in"

echo "- a published website"
get "$sites/_health" | grep -qx ok || fail "the publishing server does not answer"
project=$(post /projects -H "Authorization: Bearer $token" -d '{"name":"Smoke","kind":"website"}' | field id)
python3 - "$folder/site.zip" <<'P'
import sys, zipfile
page = ('<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>T</title>'
        '<link rel="stylesheet" href="styles.css"></head><body><h1>Published</h1></body></html>')
with zipfile.ZipFile(sys.argv[1], "w") as made:
    made.writestr("index.html", page)
    made.writestr("styles.css", "h1{color:teal}")
P
# By its bare name: Git Bash takes a path before the ";" for a list of folders.
[ -z "$authority" ] || authority=$(realpath "$authority")
address=$(cd "$folder" && get -H "Authorization: Bearer $token" -F "file=@site.zip;type=application/zip" \
  -F name=smoke "$app/api/projects/$project/publication" | field site.address)
[ "$address" = "$sites/smoke/" ] || fail "the site is said to be at $address"
get "$address" -D "$folder/headers" | grep -q '<h1>Published</h1>' || fail "the site is not shown"
case "$(header content-security-policy)" in "default-src 'none'"*) ;; *) fail "the site has no policy of its own" ;; esac
[ -z "$(header set-cookie)" ] || fail "visitors get a cookie"
get "${address}styles.css" | grep -q teal || fail "the site has no styles"
get "$sites/_report" | grep -q '<form' || fail "nobody can report a site"

echo "- the two addresses stay apart"
status() { curl -sS --max-time 30 ${authority:+--cacert "$authority"} -o "$folder/body" -w '%{http_code}' "$1"; }
[ "$(status "$sites/api/health/ready")" = 404 ] || fail "the API answers at the publishing address"
status "$app/smoke/" > /dev/null
if grep -q '<h1>Published</h1>' "$folder/body"; then fail "the site is also at Studio's address"; fi
echo "all well"
