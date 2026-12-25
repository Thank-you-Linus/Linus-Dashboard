#!/usr/bin/env bash
#
# Tests for scripts/check-no-committed-build.sh (throwaway repositories, no network).
# Every case copies the repository's real .gitignore and runs the real script.
# Usage: bash tests/ci/check-no-committed-build.test.sh

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
SCRIPT_UNDER_TEST="$ROOT/scripts/check-no-committed-build.sh"
GITIGNORE="$ROOT/.gitignore"
WWW="custom_components/linus_dashboard/www"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# Keep git from finding a repository above the throwaway directories.
export GIT_CEILING_DIRECTORIES="$WORK"

PASS=0
FAIL=0

ok()   { PASS=$((PASS + 1)); echo "  ok   - $1"; }
fail() { FAIL=$((FAIL + 1)); echo "  FAIL - $1"; }
check() { # check <description> <command...>
    local d="$1"; shift
    if "$@" >/dev/null 2>&1; then ok "$d"; else fail "$d"; fi
}

# new_repo <dir>: throwaway repository with the real .gitignore committed
new_repo() {
    mkdir -p "$1/$WWW"
    git -C "$1" init -q
    git -C "$1" config user.email "test@example.com"
    git -C "$1" config user.name "Test"
    git -C "$1" config commit.gpgsign false
    cp "$GITIGNORE" "$1/.gitignore"
}

# add_third_party <dir>: the committed third-party files, tracked normally
add_third_party() {
    mkdir -p "$1/$WWW/lovelace-mushroom"
    echo "// browser_mod" > "$1/$WWW/browser_mod.js"
    echo "// mushroom" > "$1/$WWW/lovelace-mushroom/x.js"
    git -C "$1" add -A
    git -C "$1" commit -q -m "chore: third-party files"
}

# add_build <dir>: build output on disk (not added)
add_build() {
    echo "// bundle" > "$1/$WWW/linus-strategy.js"
    echo "{}" > "$1/$WWW/linus-strategy.js.map"
    echo "// chunk" > "$1/$WWW/123.abcdef12.js"
}

run_guard() { # run_guard <dir>: runs the script in <dir>, output in <dir>/.guard.out
    (cd "$1" && bash "$SCRIPT_UNDER_TEST" >"$1/.guard.out" 2>&1)
}

expect_rc() { # expect_rc <description> <expected> <actual>
    if [ "$3" -eq "$2" ]; then ok "$1: exit code $2"; else fail "$1: exit code $2 (got $3)"; fi
}

echo "1. third-party files tracked, build untracked on disk"
R="$WORK/clean"
new_repo "$R"; add_third_party "$R"; add_build "$R"
run_guard "$R"; expect_rc "clean" 0 $?
check "success message" grep -q 'No generated build file is tracked' "$R/.guard.out"

echo "2. linus-strategy.js and its .map force-added"
R="$WORK/bundle"
new_repo "$R"; add_third_party "$R"; add_build "$R"
git -C "$R" add -f "$WWW/linus-strategy.js" "$WWW/linus-strategy.js.map"
git -C "$R" commit -q -m "build"
run_guard "$R"; expect_rc "bundle" 1 $?
check "linus-strategy.js listed" grep -q "^  $WWW/linus-strategy.js\$" "$R/.guard.out"
check "linus-strategy.js.map listed" grep -q "^  $WWW/linus-strategy.js.map\$" "$R/.guard.out"
check "fix command given" grep -q 'git rm --cached' "$R/.guard.out"
check "annotation emitted" grep -q '^::error title=Committed build::' "$R/.guard.out"
check "third-party file not listed" bash -c "! grep -q 'browser_mod.js' '$R/.guard.out'"

echo "3. a single hashed chunk force-added"
R="$WORK/chunk"
new_repo "$R"; add_third_party "$R"; add_build "$R"
git -C "$R" add -f "$WWW/123.abcdef12.js"
git -C "$R" commit -q -m "chunk"
run_guard "$R"; expect_rc "chunk" 1 $?
check "chunk listed" grep -q "^  $WWW/123.abcdef12.js\$" "$R/.guard.out"
check "bundle not listed (not tracked)" bash -c "! grep -q '^  $WWW/linus-strategy.js' '$R/.guard.out'"

echo "4. ignored local editor/agent config force-tracked then modified"
R="$WORK/config"
new_repo "$R"; add_third_party "$R"; add_build "$R"
mkdir -p "$R/.opencode" "$R/.claude"
echo '{}' > "$R/.opencode/opencode.json"
echo '{}' > "$R/.claude/settings.local.json"
check ".opencode/opencode.json is ignored by the real .gitignore" git -C "$R" check-ignore -q --no-index .opencode/opencode.json
check ".claude/settings.local.json is ignored by the real .gitignore" git -C "$R" check-ignore -q --no-index .claude/settings.local.json
git -C "$R" add -f .opencode/opencode.json .claude/settings.local.json
git -C "$R" commit -q -m "config"
echo '{"x":1}' > "$R/.opencode/opencode.json"
echo '{"x":1}' > "$R/.claude/settings.local.json"
run_guard "$R"; expect_rc "config" 0 $?

echo "5. .gitignore without the www/ rule, bundle committed normally"
R="$WORK/norule"
new_repo "$R"; add_third_party "$R"
grep -v "^!\?$WWW/" "$GITIGNORE" > "$R/.gitignore"
add_build "$R"
git -C "$R" add -A
git -C "$R" commit -q -m "build without rule"
run_guard "$R"; expect_rc "norule" 1 $?
check "probe message" grep -q '.gitignore no longer ignores the frontend build' "$R/.guard.out"

echo "6. local core.excludesFile ignoring *.js, third-party files tracked"
R="$WORK/excludes"
new_repo "$R"; add_third_party "$R"; add_build "$R"
echo '*.js' > "$WORK/excludes-global"
git -C "$R" config core.excludesFile "$WORK/excludes-global"
# Without core.excludesFile=/dev/null the guard would list this third-party file
# (browser_mod.js is re-included by its own `!` rule, which wins over excludesFile).
check "sensitivity: plain git ls-files lists lovelace-mushroom/x.js" \
    bash -c "git -C '$R' ls-files -ci --exclude-standard -- '$WWW' | grep -q 'lovelace-mushroom/x.js'"
run_guard "$R"; expect_rc "excludes" 0 $?
check "third-party file not listed" bash -c "! grep -q 'lovelace-mushroom' '$R/.guard.out'"

echo "7. run outside a git repository"
R="$WORK/norepo"
mkdir -p "$R"
run_guard "$R"; RC=$?
if [ "$RC" -ne 0 ]; then ok "norepo: exit code non-zero ($RC)"; else fail "norepo: exit code non-zero (got 0)"; fi

echo ""
echo "Result: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
