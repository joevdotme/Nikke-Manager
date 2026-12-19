#!/usr/bin/env bash
# Open a chore(data) pull request for a catalog run that changed knowledge files.
# Does not open a pull request when CATALOG_GITHUB_TOKEN is missing.
# Enables squash auto-merge. A failing catalog-validate check leaves the PR open.
set -euo pipefail

if [ "${GITHUB_REPOSITORY:-}" != "joevdotme/Nikke-Manager" ]; then
    echo "Catalog pull requests run only on joevdotme/Nikke-Manager."
    exit 0
fi

source_name="${1:-}"
changelog="${2:-}"
if [ -z "$source_name" ] || [ -z "$changelog" ] || [ ! -f "$changelog" ]; then
    echo "Usage: scripts/open-data-pr.sh <game|prydwen|enikk> <changelog-file>"
    exit 1
fi

paths=(knowledge/nikke-database.js knowledge/source-versions.json)
if [ -f docs/nikke-changelog.md ]; then
    paths+=(docs/nikke-changelog.md)
fi
if [ -d assets/nikkes ]; then
    paths+=(assets/nikkes)
fi
if [ -z "$(git status --porcelain -- "${paths[@]}")" ]; then
    echo "No knowledge files or portraits changed. Not opening a pull request."
    exit 0
fi

if [ -z "${CATALOG_GITHUB_TOKEN:-}" ]; then
    echo "CATALOG_GITHUB_TOKEN is not set. Not opening a pull request."
    exit 1
fi

# One branch per workflow run. A rerun reuses it instead of opening a second pull request.
branch="catalog/data-${source_name}-${GITHUB_RUN_ID:-local}"
export GH_TOKEN="$CATALOG_GITHUB_TOKEN"
existing="$(gh pr list --repo joevdotme/Nikke-Manager --head "$branch" --state open --json url --jq '.[0].url // empty')"
if [ -n "$existing" ]; then
    echo "Pull request already open for this run: $existing"
    gh pr merge --repo joevdotme/Nikke-Manager "$existing" --squash --auto
    exit 0
fi
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git checkout -B "$branch"
# actions/checkout stores GITHUB_TOKEN in http.extraheader, and Git prefers that over the PAT in the push URL.
git config --unset-all http.https://github.com/.extraheader || true
git add -- "${paths[@]}"
git commit -m "chore(data): updated game resources"
remote="https://x-access-token:${CATALOG_GITHUB_TOKEN}@github.com/joevdotme/Nikke-Manager.git"
if ! git push "$remote" "HEAD:refs/heads/${branch}"; then
    existing="$(gh pr list --repo joevdotme/Nikke-Manager --head "$branch" --state open --json url --jq '.[0].url // empty')"
    if [ -n "$existing" ]; then
        echo "Pull request already open for this run: $existing"
        gh pr merge --repo joevdotme/Nikke-Manager "$existing" --squash --auto
        exit 0
    fi
    if ! git ls-remote --exit-code "$remote" "refs/heads/${branch}" >/dev/null; then
        echo "Could not push ${branch}."
        exit 1
    fi
    echo "Branch ${branch} is already on the remote. Opening the pull request for it."
fi
body="$(mktemp)"
{
    echo "## Changelog"
    echo
    cat "$changelog"
    echo
    echo "## How to test"
    echo
    echo "1. \`catalog-validate\` passes on this pull request. A failing check stays open and does not deploy."
    echo "2. After squash merge, Pages publishes \`main\` and writes the next patch number into \`VERSION\`."
    echo
    echo "## Screenshots"
    echo
    echo "No UI change."
} > "$body"
# Title stays exact so data updates group as chores in the release changelog.
# chore(data) gets no type label.
pr_url="$(gh pr create --repo joevdotme/Nikke-Manager --base main --head "$branch" --title "chore(data): updated game resources" --body-file "$body")"
rm -f "$body"
echo "$pr_url"
gh pr merge --repo joevdotme/Nikke-Manager "$pr_url" --squash --auto
