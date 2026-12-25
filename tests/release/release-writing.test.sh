#!/usr/bin/env bash
#
# Tests for the release writing reference (TK-569): the 2.0.0 story is the reference example, kept
# as published, .github/RELEASE_TEMPLATE.md is the single template, the release guide asks to read
# both before writing a stable, and the names rule holds on the texts.
# Every check is a function taking ROOT; the negative cases call the same functions on a modified
# copy in a temporary directory.
# Usage: npm run test:release, or bash tests/release/release-writing.test.sh [ROOT]

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${1:-$(cd "$SCRIPT_DIR/../.." && pwd)}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PASS=0
FAIL=0

ok()   { PASS=$((PASS + 1)); echo "  ok   - $1"; }
fail() { FAIL=$((FAIL + 1)); echo "  FAIL - $1"; }
check() { # check <description> <command...>
    local d="$1"; shift
    if "$@" >/dev/null 2>&1; then ok "$d"; else fail "$d"; fi
}
check_fails() { # check_fails <description> <command...>: ok when the check rejects the copy
    local d="$1"; shift
    if "$@" >/dev/null 2>&1; then fail "$d"; else ok "$d"; fi
}

# Published 2.0.0 texts (blobs of `git hash-object`): any change to them must be deliberate.
STORY_BLOB=145d4cea90506f4ac5287a439b4e2e41d1ab14df
DISCORD_BLOB=0d5e8f5d20fa453e06689497160c3d056dad80d3

TEMPLATE=.github/RELEASE_TEMPLATE.md
STORY=.github/release-highlights/2.0.0.md
DISCORD=.github/release-highlights/2.0.0.discord.md
GUIDE=docs/RELEASE_GUIDE.md

TEMPLATE_HEADINGS=(
    "## Before you write"
    "## Why 2.0.0 is the reference"
    "## Template"
    "## Names rule"
    "## What to leave out"
    "## Discord message"
    "## From a note to an article (Reddit)"
)
NAMES_SENTENCE='A public text names only Linus Dashboard, Home Assistant, and a neighbouring integration or product only when the release changes something for its users (compatibility, migration). Never an internal project, a work tool, or the promotion of another product.'

# Number of lines naming Linus Brain or Magic Areas on origin/main in the files this branch edits:
# the branch adds none.
NAMED_FILES=("docs/RELEASE_GUIDE.md" "docs/DOCUMENTATION_MAP.md" ".sapiens/rules/coding-standards.md" ".sapiens/context/linus-dashboard.md")
NAMED_EXPECTED=(0 0 0 0)

# --- Helpers --------------------------------------------------------------------------------

# Body of the section "<heading>" up to the next "## " heading, headings inside ``` fences ignored.
section() { # section <file> <exact heading line>
    awk -v h="$2" '
        /^```/ { fence = !fence }
        !fence && /^## / { if (on) exit; if ($0 == h) on = 1 }
        on { print }' "$1"
}

# "## " headings of a file, outside ``` fences.
headings() { # headings <file>
    awk '/^```/ { fence = !fence; next } !fence && /^## /' "$1"
}

# The exception paragraph of the names rule: the paragraph of § Names rule starting with "Exception".
exception_paragraph() { # exception_paragraph <ROOT>
    section "$1/$TEMPLATE" "## Names rule" | awk 'BEGIN { RS = "" } /^Exception/ { print }'
}

# Line numbers of <pattern> in <file>, written "line 5", "lines 30 and 70", "lines 9, 36, 49 and 76".
cited_lines() { # cited_lines <file> <pattern>
    grep -n -F "$2" "$1" | cut -d: -f1 | awk '
        { n[NR] = $0 }
        END {
            if (NR == 0) exit
            s = (NR == 1 ? "line " : "lines ")
            for (i = 1; i <= NR; i++) s = s (i == 1 ? "" : (i == NR ? " and " : ", ")) n[i]
            print s
        }'
}

contains() { # contains <text> <fixed string>
    printf '%s\n' "$1" | grep -q -F -e "$2"
}

# --- Checks (each takes ROOT) ---------------------------------------------------------------

# (a) The 2.0.0 story and Discord message are the published texts, byte for byte.
check_reference_blobs() {
    [ "$(git hash-object "$1/$STORY")" = "$STORY_BLOB" ] &&
        [ "$(git hash-object "$1/$DISCORD")" = "$DISCORD_BLOB" ]
}

# (b) The stable procedure (§ b) and the announcement (§ e) ask to read the reference and the template.
check_guide_stable() {
    local b
    b=$(section "$1/$GUIDE" "## b. Stable Release button")
    contains "$b" ".github/release-highlights/2.0.0.md" && contains "$b" ".github/RELEASE_TEMPLATE.md"
}
check_guide_announcement() {
    local e
    e=$(section "$1/$GUIDE" "## e. Stable announcement (Discord and forums)")
    contains "$e" ".github/release-highlights/2.0.0.discord.md" && contains "$e" ".github/RELEASE_TEMPLATE.md"
}

# (c) The template: its seven sections, exactly, in order.
check_template_headings() {
    local expected
    expected=$(printf '%s\n' "${TEMPLATE_HEADINGS[@]}")
    [ "$(headings "$1/$TEMPLATE")" = "$expected" ]
}

check_template_why() {
    local w trait
    w=$(section "$1/$TEMPLATE" "## Why 2.0.0 is the reference")
    for trait in "headline" "flagship feature" "screenshots" "Also in" "Good to know when updating" "English then French"; do
        contains "$w" "$trait" || return 1
    done
}

# The skeleton (```markdown block of § Template) carries the 2.0.0 headings, in order.
check_template_skeleton() {
    section "$1/$TEMPLATE" "## Template" | awk '
        BEGIN {
            n = split("# |## ✨|## 🚀 Also in|## 📝 Good to know when updating|# 🇫🇷|## ✨|## 🚀 Aussi dans|## 📝 Bon à savoir", want, "|")
            i = 1
        }
        /^```markdown$/ { inblock = 1; next }
        /^```/ { inblock = 0; next }
        inblock && /^##? / && i <= n && index($0, want[i]) == 1 { i++ }
        END { exit (i > n ? 0 : 1) }'
}

# The names rule: the exact sentence, and an exception paragraph citing the right 2.0.0 lines.
check_names_rule() {
    local r p cite
    r=$(section "$1/$TEMPLATE" "## Names rule")
    contains "$r" "$NAMES_SENTENCE" || return 1
    p=$(exception_paragraph "$1")
    [ -n "$p" ] || return 1
    for cite in "$(cited_lines "$1/$STORY" "Linus Brain")" "$(cited_lines "$1/$STORY" "Magic Areas")" \
                "$(cited_lines "$1/$DISCORD" "Magic Areas")"; do
        [ -n "$cite" ] || continue
        contains "$p" "$cite" || return 1
    done
}

check_template_discord() {
    local d s
    d=$(section "$1/$TEMPLATE" "## Discord message")
    for s in "2.0.0.discord.md" "1900" "{{VERSION}}" "{{RELEASE_URL}}"; do
        contains "$d" "$s" || return 1
    done
}

check_template_article() {
    local a s
    a=$(section "$1/$TEMPLATE" "## From a note to an article (Reddit)")
    for s in 'no "Good to know"' "one language per post" "one install link"; do
        contains "$a" "$s" || return 1
    done
}

# (f) Names rule on the texts this branch writes: in the template, Linus Brain and Magic Areas only
# inside the exception paragraph; in the other edited files, no new line naming them.
count_names() { # count_names <file or ->: occurrences of either name
    grep -o -e 'Linus Brain' -e 'Magic Areas' "$1" | wc -l | tr -d ' '
}
check_names_scope() {
    local total inside i
    total=$(count_names "$1/$TEMPLATE")
    inside=$(exception_paragraph "$1" | count_names -)
    [ "$inside" -gt 0 ] && [ "$total" = "$inside" ] || return 1
    for i in "${!NAMED_FILES[@]}"; do
        [ "$(grep -c -e 'Linus Brain' -e 'Magic Areas' "$1/${NAMED_FILES[$i]}")" = "${NAMED_EXPECTED[$i]}" ] || return 1
    done
}

# (d) The removed rules file is no longer cited, except in the history (CHANGELOG, archive).
check_old_rules_gone() {
    ! grep -r -I -l -F '.aidriven/rules/release_notes.md' "$1" \
        --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=www --exclude-dir=archive \
        --exclude=CHANGELOG.md --exclude=release-writing.test.sh >/dev/null
}

ALL_CHECKS=(check_reference_blobs check_guide_stable check_guide_announcement check_template_headings
    check_template_why check_template_skeleton check_names_rule check_template_discord
    check_template_article check_names_scope check_old_rules_gone)

# --- Repository -----------------------------------------------------------------------------

echo "Release writing reference ($ROOT)"
check "(a) 2.0.0 story and Discord message are the published texts" check_reference_blobs "$ROOT"
check "(b) guide § b cites the 2.0.0 story and the template" check_guide_stable "$ROOT"
check "(b) guide § e cites the 2.0.0 Discord message and the template" check_guide_announcement "$ROOT"
check "(c) template has its seven sections, in order" check_template_headings "$ROOT"
check "(c) § Why names the six traits of 2.0.0" check_template_why "$ROOT"
check "(c) § Template skeleton carries the 2.0.0 headings, in order" check_template_skeleton "$ROOT"
check "(c) § Names rule: exact sentence and the exception lines of 2.0.0" check_names_rule "$ROOT"
check "(c) § Discord message: example, 1900, placeholders" check_template_discord "$ROOT"
check "(c) § Article: no Good to know, one language, one install link" check_template_article "$ROOT"
check "(f) Linus Brain / Magic Areas only in the exception paragraph" check_names_scope "$ROOT"
check "(d) .aidriven/rules/release_notes.md cited nowhere" check_old_rules_gone "$ROOT"

# --- Negative cases: the same functions on modified copies ----------------------------------

# edit <file> <sed script>: portable in-place edit (GNU and BSD sed differ on -i)
edit() {
    sed "$2" "$1" > "$1.tmp" && mv "$1.tmp" "$1"
}

copy_of() { # copy_of <name>: fresh copy of the files the checks read; prints its path
    local c="$WORK/$1" f
    for f in "$TEMPLATE" "$STORY" "$DISCORD" "$GUIDE" "${NAMED_FILES[@]}"; do
        mkdir -p "$c/$(dirname "$f")"
        cp "$ROOT/$f" "$c/$f"
    done
    echo "$c"
}

echo "Negative cases"
C=$(copy_of control)
control_ok=0
for fn in "${ALL_CHECKS[@]}"; do "$fn" "$C" >/dev/null 2>&1 || control_ok=1; done
[ "$control_ok" -eq 0 ] && ok "an unmodified copy passes every check" || fail "an unmodified copy passes every check"

C=$(copy_of extra-byte)
printf ' ' >> "$C/$STORY"
check_fails "one extra byte in 2.0.0.md is refused" check_reference_blobs "$C"

C=$(copy_of missing-heading)
edit "$C/$TEMPLATE" '/^## What to leave out$/d'
check_fails "a template without § What to leave out is refused" check_template_headings "$C"

C=$(copy_of swapped-headings)
edit "$C/$TEMPLATE" 's/^## What to leave out$/@@A@@/; s/^## Discord message$/## What to leave out/; s/^@@A@@$/## Discord message/'
check_fails "two template sections swapped are refused" check_template_headings "$C"

C=$(copy_of skeleton)
edit "$C/$TEMPLATE" '/^## 🚀 Aussi dans/d'
check_fails "a skeleton without its French Also in heading is refused" check_template_skeleton "$C"

C=$(copy_of names-sentence)
edit "$C/$TEMPLATE" 's/^A public text names only Linus Dashboard/A public text names mostly Linus Dashboard/'
check_fails "a changed word in the names sentence is refused" check_names_rule "$C"

C=$(copy_of names-outside)
edit "$C/$TEMPLATE" 's/^- \*\*A telling headline.\*\*/- **A telling headline, as Linus Brain users know.**/'
check_fails "Linus Brain outside the exception paragraph is refused" check_names_scope "$C"

C=$(copy_of guide-global)
edit "$C/$GUIDE" '/^## b\. Stable Release button$/,/^## c\. /s#\.github/release-highlights/2\.0\.0\.md#the reference#g'
printf '\nSee .github/release-highlights/2.0.0.md and .github/RELEASE_TEMPLATE.md.\n' >> "$C/$GUIDE"
check_fails "the 2.0.0 story cited outside § b is refused" check_guide_stable "$C"

C=$(copy_of old-rules)
printf 'See .aidriven/rules/release_notes.md\n' >> "$C/$GUIDE"
check_fails "a citation of the removed rules file is refused" check_old_rules_gone "$C"

echo
echo "Result: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
