#!/usr/bin/env bash
#
# Committed build guard (TK-416): fails when a generated frontend build file is
# tracked in custom_components/linus_dashboard/www/.
#
# `npm run build` writes linus-strategy.js, its .map and content-hashed chunks to
# www/. They are ignored by .gitignore and must never be committed (AGENTS.md):
# CI publishes the build as the `build-output` artifact instead.
#
# Only the repository's own .gitignore files are read (core.excludesFile is
# disabled), so the result is the same in CI and on a developer machine.
#
# Exit codes: 0 = nothing generated is tracked, 1 = build tracked or rule
# removed from .gitignore, 2 = not run inside a git repository.
# Usage: bash scripts/check-no-committed-build.sh

set -euo pipefail

BUILD_DIR="custom_components/linus_dashboard/www"
PROBE="$BUILD_DIR/linus-strategy.js"

if ! TOP="$(git rev-parse --show-toplevel 2>/dev/null)"; then
    echo "::error title=Committed build::Not inside a git repository: cannot check the frontend build." >&2
    exit 2
fi
cd "$TOP"

# A PR that drops the www/ rule from .gitignore could commit the bundle without
# force-adding it, and the detection below would then list nothing.
if ! git -c core.excludesFile=/dev/null check-ignore -q --no-index "$PROBE"; then
    echo "::error title=Committed build::.gitignore no longer ignores the frontend build ($PROBE). Restore the www/ rules in .gitignore (see AGENTS.md)."
    exit 1
fi

# Tracked files that .gitignore ignores. The third-party files re-included by
# `!` rules are not ignored, so they are not listed.
TRACKED="$(git -c core.excludesFile=/dev/null ls-files -ci --exclude-standard -- "$BUILD_DIR")"

if [ -z "$TRACKED" ]; then
    echo "✅ No generated build file is tracked in $BUILD_DIR"
    exit 0
fi

echo "::error title=Committed build::Generated frontend build files are tracked in $BUILD_DIR. They must never be committed (see AGENTS.md)."
echo "Tracked generated files:"
while IFS= read -r file; do
    echo "  $file"
done <<< "$TRACKED"
echo ""
echo "Fix: remove them from the index (your local copies stay on disk):"
printf '  git rm --cached --'
while IFS= read -r file; do
    printf " '%s'" "$file"
done <<< "$TRACKED"
printf '\n'
echo ""
echo "CI builds every pull request and publishes the result as the \`build-output\` artifact."
exit 1
