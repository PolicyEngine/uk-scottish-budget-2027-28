#!/usr/bin/env bash
# Check a served build of the dashboard (scaled down from the Autumn Budget
# repo's script): every tab answers 200 under the base path (a hidden view's
# address too: it opens a published one), the page carries the robots noindex
# meta and the X-Robots-Tag header, the banner is on the page, and
# results.json is served and holds no more than the published views show
# (dashboard/src/lib/publishedViews.json), and outlook.json is not served while
# none of them reads it. A local build's root must lead to
# the page (elsewhere the root can be another site's, as policyengine.org's).
#
# Usage: scripts/smoke-built-site.sh [site URL] [banner prefix]
#   default (or "") http://127.0.0.1:3000 and the base path in
#   dashboard/src/lib/basePath.json
#   banner prefix: text the banner must start with (MOCK for a drill build),
#   or RELEASE for a released build (NEXT_PUBLIC_RELEASE=1): then the page
#   must be indexable (no noindex meta or header), carry no banner, have the
#   released title, description and link-preview card and name its canonical
#   address, and results.json must be the final file for the published views
# Needs node and the dashboard's packages (bun install), as the build does:
# it reads the titles from dashboard/src/lib/release.mjs, the base path as
# JSON, and checks results.json with dashboard/scripts/check-public-files.mjs.
set -euo pipefail

# The base path, as the Next config reads it
BASE_PATH_JSON="$(cd "$(dirname "$0")/.." && pwd)/dashboard/src/lib/basePath.json"
BASE_PATH=$(node -p 'require(process.argv[1]).basePath' "$BASE_PATH_JSON")
SITE="${1:-http://127.0.0.1:3000$BASE_PATH}"
SITE="${SITE%/}"
BANNER_PREFIX="${2:-}"
# Every view's address, the hidden ones' too, and a hidden sub-tab's
TABS=("" "?tab=dashboard" "?tab=household" "?tab=outlook" "?tab=outlook&sub=poverty" "?tab=policies" "?tab=methodology")

# The page titles, from the release switch itself
RELEASE_MJS="$(cd "$(dirname "$0")/.." && pwd)/dashboard/src/lib/release.mjs"
title_of() {
  node --input-type=module -e 'const m = await import(process.argv[1]); console.log(m[process.argv[2]].title)' "$RELEASE_MJS" "$1"
}
RELEASED_TITLE=$(title_of RELEASED_METADATA)
PRE_RELEASE_TITLE=$(title_of PRE_RELEASE_METADATA)
# The page's one address, as a released page names it
CANONICAL=$(node --input-type=module -e 'const m = await import(process.argv[1]); console.log(m.CANONICAL_URL)' "$RELEASE_MJS")
# The link preview's card
CARD=$(node --input-type=module -e 'const m = await import(process.argv[1]); console.log(m.OG_CARD.file)' "$RELEASE_MJS")
# A released page's description and card, which say what the published views show
head_problems() {
  node --input-type=module -e '
    const { readFileSync } = await import("node:fs");
    const { RELEASED_METADATA, OG_IMAGE } = await import(process.argv[1]);
    const html = readFileSync(process.argv[2], "utf8");
    const text = (s) => s.replace(/&#x27;|&apos;/g, "\u0027").replace(/&quot;/g, "\u0022").replace(/&amp;/g, "&");
    const content = (key, name) => text(html.match(new RegExp(`<meta ${key}="${name}" content="([^"]*)"`))?.[1] ?? "");
    if (content("name", "description") !== RELEASED_METADATA.description) console.log("the description is not the released one");
    if (content("property", "og:image") !== OG_IMAGE.url) console.log("the link preview is not " + OG_IMAGE.url);
  ' "$RELEASE_MJS" "$1" 2>&1
}

# The build's own guard on public files: what the published views allow
GUARD_MJS="$(cd "$(dirname "$0")/.." && pwd)/dashboard/scripts/check-public-files.mjs"
# (by the environment: the guard runs as a script when it is the first argument)
results_problems() {
  GUARD="$GUARD_MJS" FILE="$1" MODE="$BANNER_PREFIX" node --input-type=module -e '
    const { GUARD, FILE, MODE } = process.env;
    const guard = await import(GUARD);
    for (const p of [...guard.hiddenPopulationProblems(FILE), ...guard.releaseResultsProblems(FILE, MODE === "RELEASE")]) console.log(p);
  ' 2>&1 || echo "the guard did not run (bun install in dashboard/?)"
}

failures=0
served=$(mktemp -d)
body="$served/body"
headers="$served/headers"
trap 'rm -rf "$served"' EXIT

fetch() {
  curl --silent --show-error --dump-header "$headers" --output "$body" \
    --write-out '%{http_code}' --max-time 60 "$1" || echo "000"
}

for tab in "${TABS[@]}"; do
  url="$SITE$tab"
  code=$(fetch "$url")
  if [ "$code" != 200 ]; then
    echo "FAIL $url: HTTP $code"
    failures=$((failures + 1))
    continue
  fi
  meta=$(grep -o '<meta name="robots"[^>]*>' "$body" || true)
  title=$(grep -o '<title>[^<]*</title>' "$body" | head -1 | sed -e 's/^<title>//' -e 's/<\/title>$//' -e 's/&amp;/\&/g' || true)
  if [ "$BANNER_PREFIX" = RELEASE ]; then
    # "ok" only when this page raised no failure
    before=$failures
    if printf '%s' "$meta" | grep -q noindex || grep -qi '^x-robots-tag:.*noindex' "$headers"; then
      echo "FAIL $url: released build still carries noindex ($meta)"
      failures=$((failures + 1))
    fi
    if grep -q 'data-testid="pre-release-banner"' "$body" || grep -qi 'pre-release template' "$body"; then
      echo "FAIL $url: released build still shows the pre-release banner or title"
      failures=$((failures + 1))
    fi
    if [ "$title" != "$RELEASED_TITLE" ]; then
      echo "FAIL $url: the title is not the released one ($title)"
      failures=$((failures + 1))
    fi
    if ! grep -q "<link rel=\"canonical\" href=\"$CANONICAL\"" "$body"; then
      echo "FAIL $url: the canonical address is not $CANONICAL"
      failures=$((failures + 1))
    fi
    head=$(head_problems "$body" || true)
    if [ -n "$head" ]; then
      printf '%s\n' "$head" | sed -e "s|^|FAIL $url: |"
      failures=$((failures + 1))
    fi
    if [ "$failures" = "$before" ]; then echo "ok   $url"; fi
    continue
  fi
  # "ok" only when this page raised no failure
  before=$failures
  if ! printf '%s' "$meta" | grep -q noindex || ! printf '%s' "$meta" | grep -q nofollow; then
    echo "FAIL $url: robots meta is not noindex, nofollow ($meta)"
    failures=$((failures + 1))
  fi
  if ! grep -qi '^x-robots-tag:.*noindex' "$headers"; then
    echo "FAIL $url: no X-Robots-Tag noindex header"
    failures=$((failures + 1))
  fi
  if [ "$title" != "$PRE_RELEASE_TITLE" ]; then
    echo "FAIL $url: the title is not the pre-release one ($title)"
    failures=$((failures + 1))
  fi
  if ! grep -q 'data-testid="pre-release-banner"' "$body"; then
    echo "FAIL $url: the banner is missing"
    failures=$((failures + 1))
  elif [ -n "$BANNER_PREFIX" ] && ! grep -q "data-testid=\"pre-release-banner\"[^>]*>$BANNER_PREFIX" "$body"; then
    echo "FAIL $url: the banner does not start with $BANNER_PREFIX"
    failures=$((failures + 1))
  fi
  if [ "$failures" = "$before" ]; then echo "ok   $url"; fi
done

code=$(fetch "$SITE/data/results.json")
if [ "$code" != 200 ] || [ ! -s "$body" ]; then
  echo "FAIL $SITE/data/results.json: HTTP $code"
  failures=$((failures + 1))
elif [ "$BANNER_PREFIX" = RELEASE ] && ! node -e '
    let meta;
    try { meta = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).meta ?? {}; } catch { process.exit(1); }
    process.exit(meta.status === "published" && meta.placeholder !== true ? 0 : 1);
  ' "$body"; then
  # A released site serves the final file only: meta.status published, not a placeholder
  echo "FAIL $SITE/data/results.json: a released site serves results that are not final (meta)"
  failures=$((failures + 1))
else
  # The guard goes by the file's name
  cp "$body" "$served/results.json"
  problems=$(results_problems "$served/results.json")
  if [ -n "$problems" ]; then
    printf '%s\n' "$problems" | sed -e "s|$served/|$SITE/data/|g" -e 's|^|FAIL |'
    failures=$((failures + 1))
  else
    echo "ok   $SITE/data/results.json"
  fi
fi

# The current-law outlook is served only while a published view reads it
VIEWS_MJS="$(cd "$(dirname "$0")/.." && pwd)/dashboard/src/lib/publishedViews.mjs"
OUTLOOK_READ=$(node --input-type=module -e 'const m = await import(process.argv[1]); console.log(m.OUTLOOK_PUBLISHED)' "$VIEWS_MJS")
if [ "$OUTLOOK_READ" != true ]; then
  code=$(fetch "$SITE/data/outlook.json")
  if [ "$code" != 404 ]; then
    echo "FAIL $SITE/data/outlook.json: HTTP $code while no published view reads it"
    failures=$((failures + 1))
  else
    echo "ok   $SITE/data/outlook.json is not served"
  fi
fi

if [ "$BANNER_PREFIX" = RELEASE ]; then
  code=$(fetch "$SITE/assets/$CARD")
  if [ "$code" != 200 ] || [ ! -s "$body" ]; then
    echo "FAIL $SITE/assets/$CARD: HTTP $code"
    failures=$((failures + 1))
  else
    echo "ok   $SITE/assets/$CARD"
  fi
fi

ROOT="${SITE%"$BASE_PATH"}"
case "$ROOT" in
  http://127.0.0.1:* | http://localhost:*)
    code=$(fetch "$ROOT/")
    location=$(grep -i '^location:' "$headers" | head -1 | tr -d '\r' | sed -e 's/^[^:]*: *//' || true)
    if [ "$code" != 307 ] || { [ "$location" != "$BASE_PATH" ] && [ "$location" != "$SITE" ]; }; then
      echo "FAIL $ROOT/: HTTP $code to ${location:-nowhere}, not a redirect to $BASE_PATH"
      failures=$((failures + 1))
    else
      echo "ok   $ROOT/ -> $location"
    fi
    ;;
esac

if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed"
  exit 1
fi
echo "All checks passed"
