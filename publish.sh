#!/usr/bin/env bash
# One-command publish: pull latest -> rebuild data -> commit -> push to GitHub Pages.
# Usage:
#   ./publish.sh                 (prompts for a message, Enter = auto message)
#   ./publish.sh "blog: new post"
#   ./publish.sh --skip-build "message"
set -euo pipefail
cd "$(dirname "$0")"

MSG=""; SKIP_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    *) MSG="$arg" ;;
  esac
done

fail() { echo -e "\nERROR: $*" >&2; exit 1; }

command -v git >/dev/null || fail "git not found."
[ "$SKIP_BUILD" = 1 ] || command -v node >/dev/null || fail "node not found (needed for scripts/build-data.mjs)."
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "not a git repository: $PWD"

branch="$(git branch --show-current)"
if [ "$branch" != "main" ]; then
  echo "Switching to main (was on '$branch')..."
  git checkout main || fail "could not switch to main - resolve conflicts first, then re-run."
fi

# 1. Pull first (browser-published blog posts commit straight to GitHub).
stashed=0
if [ -n "$(git status --porcelain)" ]; then
  echo "Stashing local changes so we can pull the latest from GitHub..."
  git stash push -m "publish-auto" --include-untracked
  stashed=1
fi
echo "Pulling latest from GitHub (origin/main)..."
git pull --rebase origin main || fail "git pull failed. Fix the conflict, then re-run ./publish.sh (stashed work: git stash list)."
if [ "$stashed" = 1 ]; then
  git stash pop || fail "stash pop conflict after pull. Resolve conflicts, then: git add -A && git commit && git push origin main"
fi

# 2. Rebuild baked data.
if [ "$SKIP_BUILD" = 0 ]; then
  echo "Rebuilding site data (node scripts/build-data.mjs)..."
  node scripts/build-data.mjs || fail "build-data.mjs failed - fix the error above, nothing was committed."
fi

# 3. Stage + commit.
git add -A
if git diff --cached --quiet; then
  echo -e "\nNothing to publish - working tree already matches GitHub."
  exit 0
fi
if [ -z "$MSG" ]; then
  default="update: $(date '+%Y-%m-%d %H:%M')"
  read -rp "Commit message [$default] " typed || typed=""
  MSG="${typed:-$default}"
fi
git commit -m "$MSG"

# 4. Push -> GitHub Actions deploys Pages.
echo "Pushing to GitHub (origin/main)..."
git push origin main || fail "git push failed (network or auth?). Commit is saved locally - re-run ./publish.sh once fixed."

echo -e "\nPublished. Live in ~30-60s at: https://amnxsec.github.io/amnx/"
