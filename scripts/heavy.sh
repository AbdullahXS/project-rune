#!/usr/bin/env bash
# Runs a memory-hungry command (browser tests, full builds) while no other worktree runs one,
# first come, first served:
#   bash scripts/heavy.sh pnpm exec playwright test e2e/text.spec.ts
lock="${RUNE_LOCK:-$(dirname "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")")/.rune-heavy.lock}"
# While this file exists, worktrees of waves 2 and 3 leave the lock to the work waiting for release.
hold="$lock.wave1-first"
queue="$lock.queue"
mkdir -p "$queue"
ticket="$(date +%s%N)-$$"
: > "$queue/$ticket"
release() {
  rm -f "$queue/$ticket"
  [ "$(cat "$lock/pid" 2>/dev/null)" = $$ ] || return
  rm -f "$lock/pid"
  for _ in 1 2 3 4 5 6 7 8 9 10; do rmdir "$lock" 2>/dev/null && return; sleep 0.2; done
}
trap release EXIT
trap 'exit 130' INT TERM HUP

here="$(cd "$(dirname "$0")" && pwd)"
my_turn() {
  # On hold a run gives up its ticket, so that it blocks nobody; later it gets its old place back.
  case "$here" in */rune-w[23]-*) [ -e "$hold" ] && { rm -f "$queue/$ticket"; return 1; } ;; esac
  [ -e "$queue/$ticket" ] || : > "$queue/$ticket"
  local t
  for t in "$queue"/*; do
    [ "$t" = "$queue/$ticket" ] && return 0
    kill -0 "${t##*-}" 2>/dev/null && return 1
    rm -f "$t"
  done
  return 1
}
until my_turn && mkdir "$lock" 2>/dev/null && echo $$ 2>/dev/null > "$lock/pid"; do
  owner=$(cat "$lock/pid" 2>/dev/null)
  if [ -n "$owner" ]; then
    # Left behind by a run that was killed.
    kill -0 "$owner" 2>/dev/null || { rm -f "$lock/pid"; rmdir "$lock" 2>/dev/null; }
  else
    # Left behind empty: Windows refuses to remove the folder while a waiting run reads the file.
    made=$(stat -c %Y "$lock" 2>/dev/null) && [ $(($(date +%s) - made)) -gt 20 ] && rmdir "$lock" 2>/dev/null
  fi
  sleep 2
done
rm -f "$queue/$ticket"
"$@"
