#!/usr/bin/env bash
#
# scripts/post-deploy-check.sh — post-deploy smoke checks for OPTECH ERP.
#
# Verifies against a RUNNING server:
#   1. /api/health answers 200
#   2. App-shell CSP keeps the clickjacking protections
#      (frame-ancestors 'none', object-src 'none', base-uri 'self',
#       X-Frame-Options SAMEORIGIN, no unsafe-eval)
#   3. Every /print/ template serves with frame-ancestors 'self' (the hidden
#      iframe print pipeline needs it) and never 'none'. 200 (ungated) and
#      401 (auth-gated) are both acceptable — the CSP header is checked either
#      way, so the script stays valid if templates become token-protected.
#   4. /api/pdf/* endpoints are mounted and auth-gated:
#        without a token       -> 401
#        with token, bogus id  -> 404
#        with token, real id   -> 200 application/pdf starting with %PDF
#   5. WhatsApp linked device health (WARNINGS, not failures):
#        worker reachable via /api/whatsapp/linked-device/status and connected
#        no client self-restarts in the last hour (a self-heal loop silently
#        drops incoming messages — phone and ERP drift apart)
#        restart frequency sane (uptime per restart >= ~3 min) when any occurred
#
# The PDF id checks are READ-only — nothing is ever created or modified.
#
# Usage:
#   scripts/post-deploy-check.sh [-H host] [-p port] [-u user] [-P pass] [-t seconds]
#
# Exit codes:
#   0  all checks passed
#   1  one or more checks failed
#   2  usage error
#
# Examples:
#   scripts/post-deploy-check.sh                          # local default (127.0.0.1:3000, admin/1234)
#   scripts/post-deploy-check.sh -H 192.168.1.9 -p 3000   # LAN address
#   scripts/post-deploy-check.sh -u admin -P s3cret       # custom credentials

set -u

HOST=127.0.0.1
PORT=3000
USER_NAME=admin
PASSWD=1234
TIMEOUT=10

usage() {
  grep '^#' "$0" | sed 's/^# \{0,1\}//' | sed -n '2,32p'
  exit "${1:-0}"
}

while getopts ":H:p:u:P:t:h" opt; do
  case "$opt" in
    H) HOST=$OPTARG ;;
    p) PORT=$OPTARG ;;
    u) USER_NAME=$OPTARG ;;
    P) PASSWD=$OPTARG ;;
    t) TIMEOUT=$OPTARG ;;
    h) usage 0 ;;
    :) echo "post-deploy-check: option -$OPTARG needs a value" >&2; usage 2 ;;
    \?) echo "post-deploy-check: unknown option -$OPTARG" >&2; usage 2 ;;
  esac
done

BASE="http://$HOST:$PORT"

if [ -t 1 ]; then
  C_G=$'\033[32m'; C_R=$'\033[31m'; C_Y=$'\033[33m'; C_B=$'\033[36m'; C_0=$'\033[0m'
else
  C_G=''; C_R=''; C_Y=''; C_B=''; C_0=''
fi

PASSED=0
FAILED=0
SKIPPED=0
WARNED=0
FAILED_LIST=''

pass() { PASSED=$((PASSED+1)); printf '  %sPASS%s %s\n' "$C_G" "$C_0" "$1"; }
fail() { FAILED=$((FAILED+1)); FAILED_LIST="${FAILED_LIST}  - $1\n"; printf '  %sFAIL%s %s\n' "$C_R" "$C_0" "$1"; }
skip() { SKIPPED=$((SKIPPED+1)); printf '  %sSKIP%s %s\n' "$C_Y" "$C_0" "$1"; }
warn() { WARNED=$((WARNED+1)); printf '  %sWARN%s %s\n' "$C_Y" "$C_0" "$1"; }
section() { printf '\n%s%s%s\n' "$C_B" "$1" "$C_0"; }

# probe URL -> sets PROBE_STATUS (000 on connection failure) and PROBE_HEADERS
probe() {
  local out status
  out=$(curl -sS --max-time "$TIMEOUT" -D - -o /dev/null "$1" 2>/dev/null)
  status=$?
  if [ "$status" -ne 0 ]; then
    PROBE_STATUS=000
    PROBE_HEADERS=''
    return
  fi
  PROBE_STATUS=$(printf '%s\n' "$out" | awk 'NR==1{print $2}')
  PROBE_HEADERS=$(printf '%s\n' "$out" | tr -d '\r')
}

csp_of() {
  printf '%s\n' "$PROBE_HEADERS" | grep -i '^content-security-policy:' | head -n 1 | cut -d' ' -f2-
}

header_of() { # $1 = header name (case-insensitive) -> value or ''
  printf '%s\n' "$PROBE_HEADERS" | grep -i "^$1:" | head -n 1 | cut -d' ' -f2-
}

has() { # $1 = ERE, $2 = haystack
  printf '%s\n' "$2" | grep -Eq "$1"
}

# pdf_probe KIND ID TOKEN -> sets PDF_STATUS, PDF_CTYPE, PDF_MAGIC
# TOKEN empty = unauthenticated request.
pdf_probe() {
  local tmp meta
  tmp=$(mktemp)
  if [ -n "${3:-}" ]; then
    meta=$(curl -sS --max-time "$TIMEOUT" -H "x-auth-token: $3" -o "$tmp" \
           -w '%{http_code}|%{content_type}' "$BASE/api/pdf/$1/$2" 2>/dev/null)
  else
    meta=$(curl -sS --max-time "$TIMEOUT" -o "$tmp" \
           -w '%{http_code}|%{content_type}' "$BASE/api/pdf/$1/$2" 2>/dev/null)
  fi
  if [ -z "$meta" ]; then meta='000|'; fi
  PDF_STATUS=${meta%%|*}
  PDF_CTYPE=${meta#*|}
  PDF_MAGIC=$(head -c 4 "$tmp" 2>/dev/null)
  rm -f "$tmp"
}

do_login() {
  local resp
  resp=$(curl -sS --max-time "$TIMEOUT" -H 'Content-Type: application/json' \
         -d "{\"username\":\"$USER_NAME\",\"password\":\"$PASSWD\"}" \
         "$BASE/api/auth/login" 2>/dev/null)
  TOKEN=$(printf '%s' "$resp" | node -e "
    let s='';
    process.stdin.on('data', d => s += d).on('end', () => {
      try { const j = JSON.parse(s); console.log(j.token || ''); } catch (e) { console.log(''); }
    });")
}

# first_id COLLECTION -> first record id in a collection ('' if none)
first_id() {
  curl -sS --max-time "$TIMEOUT" -H "x-auth-token: $TOKEN" "$BASE/api/db/$1" 2>/dev/null | node -e "
    let s='';
    process.stdin.on('data', d => s += d).on('end', () => {
      try {
        const a = JSON.parse(s);
        const r = Array.isArray(a) ? a.find(x => x && x.id) : null;
        console.log(r ? String(r.id) : '');
      } catch (e) { console.log(''); }
    });"
}

echo "OPTECH ERP — post-deploy checks"
echo "target: $BASE"

# ── 1. Health ────────────────────────────────────────────────────────────────
section "== [1/5] Health =="
probe "$BASE/api/health"
if [ "$PROBE_STATUS" = "200" ]; then
  pass "GET /api/health -> 200"
else
  fail "GET /api/health -> $PROBE_STATUS (expected 200 — is the server up at $BASE ?)"
fi

# ── 2. App-shell security headers ────────────────────────────────────────────
section "== [2/5] App shell CSP / security headers =="
probe "$BASE/"
if [ "$PROBE_STATUS" = "200" ]; then
  pass "GET / -> 200"
else
  fail "GET / -> $PROBE_STATUS (expected 200)"
fi
csp=$(csp_of)
if [ -z "$csp" ]; then
  fail "app shell: no Content-Security-Policy header"
else
  if has "frame-ancestors[[:space:]]*'none'" "$csp"; then
    pass "frame-ancestors 'none' (clickjacking protection intact)"
  else
    fail "app shell CSP missing frame-ancestors 'none'"
  fi
  if has "object-src[[:space:]]*'none'" "$csp"; then
    pass "object-src 'none'"
  else
    fail "app shell CSP missing object-src 'none'"
  fi
  if has "base-uri[[:space:]]*'self'" "$csp"; then
    pass "base-uri 'self'"
  else
    fail "app shell CSP missing base-uri 'self'"
  fi
  if has "unsafe-eval" "$csp"; then
    fail "unsafe-eval present in app shell CSP (must stay removed)"
  else
    pass "no unsafe-eval in CSP"
  fi
fi
xfo=$(header_of 'x-frame-options')
if printf '%s' "$xfo" | grep -qi 'sameorigin'; then
  pass "X-Frame-Options: SAMEORIGIN"
else
  fail "X-Frame-Options missing or not SAMEORIGIN (got: '$xfo')"
fi

# ── 3. Print templates: frame-ancestors 'self' ───────────────────────────────
section "== [3/5] Print templates CSP (frame-ancestors 'self') =="
PRINT_PAGES="Quotation.html INVOICE.html Cash-Receipt.html PURCHASE_ORDER.html Dispatch-Note.html"
for page in $PRINT_PAGES; do
  probe "$BASE/print/$page"
  csp=$(csp_of)
  case "$PROBE_STATUS" in
    200) pass "/print/$page -> 200" ;;
    401) pass "/print/$page -> 401 (auth-gated — CSP still checked below)" ;;
    *)   fail "/print/$page -> $PROBE_STATUS (expected 200 or 401; template missing?)" ;;
  esac
  if [ -z "$csp" ]; then
    fail "/print/$page: no Content-Security-Policy header"
    continue
  fi
  if has "frame-ancestors[[:space:]]*'self'" "$csp" && ! has "frame-ancestors[[:space:]]*'none'" "$csp"; then
    pass "/print/$page: frame-ancestors 'self' (print iframe allowed)"
  else
    got=$(printf '%s' "$csp" | grep -oE "frame-ancestors[^;]*" | head -n 1)
    fail "/print/$page: frame-ancestors must be 'self' (got: '$got')"
  fi
done

# ── 4. PDF endpoints: auth gate + real download ──────────────────────────────
section "== [4/5] PDF endpoints (auth gate + real download) =="
PDF_KINDS='invoice quotation purchase-order dispatch-note'

for kind in $PDF_KINDS; do
  pdf_probe "$kind" "__probe__" ""
  if [ "$PDF_STATUS" = "401" ]; then
    pass "/api/pdf/$kind: without token -> 401 (auth gate intact)"
  else
    fail "/api/pdf/$kind: without token -> $PDF_STATUS (expected 401)"
  fi
done

TOKEN=''
do_login
if [ -z "$TOKEN" ]; then
  fail "login as '$USER_NAME' failed — authenticated PDF checks cannot run (wrong credentials?)"
else
  pass "login ok (token acquired)"
  for kind in $PDF_KINDS; do
    case "$kind" in
      invoice)       col=invoices ;;
      quotation)     col=quotations ;;
      purchase-order) col=purchase_orders ;;
      dispatch-note) col=dispatch_notes ;;
    esac
    id=$(first_id "$col")
    if [ -z "$id" ]; then
      skip "/api/pdf/$kind: no records in '$col' — real-download check skipped"
    else
      pdf_probe "$kind" "$id" "$TOKEN"
      if [ "$PDF_STATUS" = "200" ] \
         && printf '%s' "$PDF_CTYPE" | grep -qi 'application/pdf' \
         && [ "$PDF_MAGIC" = "%PDF" ]; then
        pass "/api/pdf/$kind/$id -> 200 application/pdf (%PDF magic ok)"
      else
        fail "/api/pdf/$kind/$id -> $PDF_STATUS, type='$PDF_CTYPE', magic='$PDF_MAGIC' (expected 200 application/pdf %PDF)"
      fi
    fi
    pdf_probe "$kind" "__definitely_missing__" "$TOKEN"
    if [ "$PDF_STATUS" = "404" ]; then
      pass "/api/pdf/$kind: bogus id with token -> 404"
    else
      fail "/api/pdf/$kind: bogus id with token -> $PDF_STATUS (expected 404)"
    fi
  done
fi

# ── 5. WhatsApp linked device health (advisory warnings) ───────────────────
# The WhatsApp worker self-heals by recycling its client silently; a runaway
# self-heal loop looks "connected" between recycles while dropping incoming
# messages, so the phone and the ERP drift apart. The manager now counts
# worker self-restarts on stderr, so an ops check can WARN on:
#   - worker not running or unreachable
#   - worker running but WhatsApp not connected (needs QR scan or errored)
#   - any self-restart in the last hour (looping)
#   - too many restarts per worker lifetime (crash-looping)
# These are WARNINGS, not failures: WhatsApp may be intentionally stopped and
# a deploy check must not go red because of it.
section "== [5/5] WhatsApp linked device health (advisory) =="
WA_STATUS=$(curl -sS --max-time "$TIMEOUT" -H "x-auth-token: $TOKEN" \
  "$BASE/api/whatsapp/linked-device/status" 2>/dev/null)
WA_CONNECTED=$(printf '%s' "$WA_STATUS" | node -e "
  let s='';
  process.stdin.on('data', d => s += d).on('end', () => {
    try { const j = JSON.parse(s); console.log(j.connected === true ? 'yes' : 'no'); } catch (e) { console.log('unreachable'); }
  });")
WA_RESTARTS=$(printf '%s' "$WA_STATUS" | node -e "
  let s='';
  process.stdin.on('data', d => s += d).on('end', () => {
    try { const j = JSON.parse(s); console.log(String(typeof j.restartsLastHour === 'number' ? j.restartsLastHour : -1)); } catch (e) { console.log('-1'); }
  });")
WA_UPTIME=$(printf '%s' "$WA_STATUS" | node -e "
  let s='';
  process.stdin.on('data', d => s += d).on('end', () => {
    try { const j = JSON.parse(s); console.log(String(typeof j.workerUptimeSec === 'number' ? j.workerUptimeSec : 0)); } catch (e) { console.log('0'); }
  });")
WA_PHONE=$(printf '%s' "$WA_STATUS" | node -e "
  let s='';
  process.stdin.on('data', d => s += d).on('end', () => {
    try { const j = JSON.parse(s); console.log(String(j.phone || '')); } catch (e) { console.log(''); }
  });")
case "$WA_CONNECTED" in
  unreachable)
    warn "worker unreachable (never started or stopped — start it from the WhatsApp module if intended)"
    ;;
  yes)
    pass "worker connected${WA_PHONE:+ ($WA_PHONE)}"
    ;;
  no)
    warn "worker reachable but not connected (state may need QR re-scan)"
    ;;
esac
if [ "$WA_CONNECTED" != "unreachable" ]; then
  if [ "$WA_RESTARTS" -lt 0 ]; then
    warn "restart counter unavailable (older worker? restart the linked device once to pick it up)"
  elif [ "$WA_RESTARTS" -eq 0 ]; then
    pass "no client self-restarts in the last hour"
  else
    warn "$WA_RESTARTS client self-restart(s) in the last hour — incoming messages may have been dropped during recycles"
  fi
  if [ "$WA_RESTARTS" -gt 0 ] && [ "$WA_UPTIME" -gt 0 ] && [ "$WA_UPTIME" -lt 180 ]; then
    warn "worker uptime only ${WA_UPTIME}s — possible restart loop (health: connected=$WA_CONNECTED, restarts/h=$WA_RESTARTS)"
  fi
fi

# ── Summary ──────────────────────────────────────────────────────────────────
TOTAL=$((PASSED + FAILED + SKIPPED))
printf '\n%s\n' "────────────────────────────────────────────"
printf 'Checks: %d · passed: %d · failed: %d · skipped: %d · warnings: %d\n' "$TOTAL" "$PASSED" "$FAILED" "$SKIPPED" "$WARNED"
if [ "$FAILED" -gt 0 ]; then
  printf '\nFailed checks:\n%b' "$FAILED_LIST"
  printf '%sRESULT: DEPLOY CHECK FAILED%s\n' "$C_R" "$C_0"
  exit 1
fi
printf '%sRESULT: ALL CHECKS PASSED%s\n' "$C_G" "$C_0"
exit 0
