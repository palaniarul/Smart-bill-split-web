#!/usr/bin/env bash
# Safe commit-and-push helper for Smart Split Bills.
# Usage: ./scripts/safe-commit-push.sh "M<N>: concise commit message"
#
# Safety rules:
# - Refuses to run if not a Git repository
# - Refuses to commit secret/keystore/db/backup files
# - Never force-pushes
# - Preserves local commit if remote push fails
# - Verifies remote commit hash with `git ls-remote`

set -euo pipefail

if [[ $# -ne 1 || -z "${1// }" ]]; then
  echo "Usage: $0 \"<commit message>\"" >&2
  exit 1
fi

COMMIT_MSG="$1"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "ERROR: Not inside a Git repository. Initialize/connect GitHub first." >&2
  exit 1
fi

# Check staged files for forbidden secrets/artifacts
STAGED="$(git diff --cached --name-only)"
if [[ -z "$STAGED" ]]; then
  echo "ERROR: No files staged. Stage authorized files explicitly with 'git add <files>'." >&2
  exit 1
fi

FORBIDDEN_REGEX='(^|/)\.env$|\.jks$|debug\.keystore$|\.db$|\.sqlite|smart-split-bills-.*\.json$'
if echo "$STAGED" | grep -E "$FORBIDDEN_REGEX" >/dev/null 2>&1; then
  echo "ERROR: Forbidden file detected in staging area:" >&2
  echo "$STAGED" | grep -E "$FORBIDDEN_REGEX" >&2
  exit 1
fi

# Commit with hook opt-out to avoid double push
SKIP_AUTO_PUSH=1 git commit -m "$COMMIT_MSG"
LOCAL_HASH="$(git rev-parse HEAD)"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
UPSTREAM="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)"

if [[ -z "$UPSTREAM" ]]; then
  echo "Committed locally: $LOCAL_HASH on '$BRANCH'. No upstream configured; push skipped."
  exit 0
fi

REMOTE="${UPSTREAM%%/*}"
echo "Pushing $LOCAL_HASH to $UPSTREAM (no force)..."
if git push "$REMOTE" "$BRANCH"; then
  REMOTE_HASH="$(git ls-remote "$REMOTE" "refs/heads/$BRANCH" | awk '{print $1}')"
  if [[ "$REMOTE_HASH" == "$LOCAL_HASH" ]]; then
    echo "SUCCESS: Push verified. $REMOTE/$BRANCH == $REMOTE_HASH"
    exit 0
  else
    echo "WARNING: Push completed, but remote hash '$REMOTE_HASH' != local hash '$LOCAL_HASH'." >&2
    exit 2
  fi
else
  echo "ERROR: Push failed. Local commit $LOCAL_HASH is safely preserved." >&2
  exit 3
fi
