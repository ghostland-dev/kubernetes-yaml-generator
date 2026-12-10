#!/usr/bin/env bash
#
# Runs the container image the way the Kubernetes manifests do (read-only root
# filesystem, no capabilities, unprivileged user) and checks what it serves.
#
#   scripts/smoke-test-image.sh [image]
#
set -euo pipefail

IMAGE="${1:-kubernetes-yaml-generator:local}"
NAME="kyg-smoke-$$"
PORT="${PORT:-18080}"
URL="http://127.0.0.1:${PORT}"

cleanup() { docker rm --force "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
  echo "FAIL  $*" >&2
  docker logs "$NAME" 2>&1 | tail -n 20 >&2 || true
  exit 1
}
pass() { echo "ok    $*"; }

docker run --detach --name "$NAME" \
  --read-only --tmpfs /tmp:uid=101,gid=101 \
  --cap-drop ALL --security-opt no-new-privileges \
  --user 101:101 \
  --publish "127.0.0.1:${PORT}:8080" \
  "$IMAGE" >/dev/null

for _ in $(seq 1 30); do
  curl --silent --fail --output /dev/null "$URL/healthz" && break
  sleep 1
done

[ "$(curl --silent "$URL/healthz")" = "ok" ] || fail "/healthz does not answer"
pass "/healthz answers"

[ "$(docker exec "$NAME" id -u)" = "101" ] || fail "the container does not run as uid 101"
pass "runs as uid 101 on a read-only root filesystem, without capabilities"

status() { curl --silent --output /dev/null --write-out '%{http_code}' "$URL$1"; }

page="$(curl --silent --fail "$URL/")" || fail "the page is not served"
grep --quiet '<div id="root">' <<<"$page" || fail "the page is not the application"
pass "serves the application"

# Every asset the page refers to has to be there.
assets="$(grep --only-matching --extended-regexp '(src|href)="\./[^"]+"' <<<"$page" | cut -d'"' -f2)"
[ -n "$assets" ] || fail "the page refers to no assets"
while read -r asset; do
  [ "$(status "/${asset#./}")" = "200" ] || fail "missing asset: $asset"
done <<<"$assets"
pass "serves the $(wc -l <<<"$assets" | tr -d ' ') assets the page refers to"

[ "$(status /.env)" = "403" ] || fail "dotfiles are served"
[ "$(status /assets/missing.js)" = "404" ] || fail "missing assets do not return 404"
pass "refuses dotfiles and unknown assets"

headers="$(curl --silent --head "$URL/" | tr -d '\r')"
header() { grep --ignore-case "^$1:" <<<"$headers" || true; }

expect_header() {
  grep --quiet --fixed-strings -- "$2" <<<"$(header "$1")" || fail "header $1 should contain: $2"
}

expect_header Content-Security-Policy "default-src 'none'"
expect_header Content-Security-Policy "frame-ancestors 'none'"
expect_header X-Content-Type-Options "nosniff"
expect_header X-Frame-Options "DENY"
expect_header Referrer-Policy "no-referrer"
expect_header Cross-Origin-Opener-Policy "same-origin"
expect_header Permissions-Policy "camera=()"
expect_header Cache-Control "no-cache"
if grep --quiet --extended-regexp "unsafe-(inline|eval)" <<<"$(header Content-Security-Policy)"; then
  fail "the content security policy allows inline code"
fi
if grep --quiet '[0-9]' <<<"$(header Server)"; then
  fail "the Server header gives the nginx version away"
fi
pass "sends the security headers"

echo "The image $IMAGE behaves as expected."
