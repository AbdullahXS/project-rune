#!/usr/bin/env bash
# Runs a memory-hungry command (browser tests, full builds) while no other worktree runs one:
#   bash scripts/heavy.sh pnpm exec playwright test e2e/text.spec.ts
lock="${RUNE_LOCK:-/e/Claude/.rune-heavy.lock}"
until mkdir "$lock" 2>/dev/null; do
  owner=$(cat "$lock/pid" 2>/dev/null)
  # Left behind by a run that was killed.
  if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; then rm -f "$lock/pid"; rmdir "$lock" 2>/dev/null; continue; fi
  sleep 2
done
echo $$ > "$lock/pid"
trap 'rm -f "$lock/pid"; rmdir "$lock"' EXIT
"$@"
