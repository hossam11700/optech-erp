#!/bin/sh
# Prints the current public WhatsApp Business webhook URL.
# Quick tunnels rotate the URL on every (re)start — after a reboot or a
# tunnel restart, run this and update the Callback URL in Meta.
#
# Log location is ~/Library/Logs/optech (NOT the project logs dir) on
# purpose: macOS TCC refuses to let the cloudflared binary open files in
# ~/Downloads, which is what made the launchd job exit with EX_CONFIG 78.
LOG="$HOME/Library/Logs/optech/cloudflared.log"
URL=$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | tail -1)
if [ -z "$URL" ]; then
  echo "No tunnel URL found. Is the service running?" >&2
  echo "  launchctl print gui/$(id -u)/com.optech.wa-cloudflared" >&2
  echo "  log: $LOG" >&2
  exit 1
fi
echo "Public base URL  : $URL"
echo "Meta Callback URL: $URL/api/wa-business/webhook"
