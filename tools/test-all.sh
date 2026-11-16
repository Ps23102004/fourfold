#!/bin/sh
# every headless suite except the long bot balance run (node tools/test-bots.mjs, ~11 min): the quick loop while building
cd "$(dirname "$0")/.." || exit 1
fail=0
for f in tools/test-*.mjs tools/hud-check.mjs; do
  [ "$f" = "tools/test-bots.mjs" ] && continue
  if node "$f" > /tmp/ff-quick.log 2>&1; then echo "pass $f: $(tail -1 /tmp/ff-quick.log | cut -c1-90)"; else echo "FAIL $f"; tail -15 /tmp/ff-quick.log; fail=1; fi
done
exit $fail
