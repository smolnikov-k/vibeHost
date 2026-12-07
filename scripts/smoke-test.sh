#!/usr/bin/env bash
# VibeHosting smoke-test wrapper: запускает playwright, при failure шлёт алерт в TG.
# Логи: /var/log/vibe-smoke.log
set -u

cd /root/vibecode/vibe-hosting
STAMP=$(date -u +'%Y-%m-%dT%H:%M:%SZ')
OUT=$(node scripts/smoke-test.mjs 2>&1)
CODE=$?

echo "[$STAMP] code=$CODE"
echo "$OUT"

if [ "$CODE" -ne 0 ]; then
  if [ -x /root/asistnoob/alerts/tg-send.sh ]; then
    MSG="🔴 <b>VibeHosting smoke-test FAILED</b>
<pre>$(echo "$OUT" | tail -20 | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')</pre>"
    /root/asistnoob/alerts/tg-send.sh "$MSG" >/dev/null 2>&1
  fi
fi

exit $CODE
