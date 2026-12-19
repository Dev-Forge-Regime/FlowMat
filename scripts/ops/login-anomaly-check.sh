#!/usr/bin/env bash
# Login anomaly check (docs/operations/login-security.md §5, pilot-readiness.md P-10). Counts, since the last run, the
# failed logins (401 on /auth/login), rate-limit answers (429 anywhere), locked accounts and permission refusals (403 off
# /auth/login), and raises an alert through backup_alert (backup-alert.sh) when one is above its limit.
#
# The application writes no log line for these events, so the counts come from what it already keeps:
#   - the request counters on the management port (http_server_requests_seconds_count by status and URI template),
#     read inside the app container. They only grow from the application's start, so the last reading is kept in
#     STATE_FILE and this run counts the difference (after a restart, everything since the start).
#   - users.locked_at, read in one read-only transaction: accounts locked, or tried while locked, since the last run.
# Neither holds an e-mail address, a password, a token or an IP, and only the counts are printed or sent.
#
# Run from cron every WINDOW_MINUTES (pilot-deployment.md §5). The first run only records where the counters stand.
# Exit: 0 all under the limits, 1 a limit was passed (alerted), 2 the counts could not be read (alerted).
#
# Settings (environment): APP_CONTAINER (flowmat-pilot-app-1), METRICS_URL (http://127.0.0.1:8081/actuator/prometheus,
# read inside APP_CONTAINER), DB_CONTAINER (flowmat-pilot-postgres-1; none counts locks as 403 answers on /auth/login),
# STATE_FILE (flowmat_backend/build/login-anomaly.state), WINDOW_MINUTES (60, only for the messages: the window is the
# time since the last run), limits per run FAILED_LOGIN_LIMIT (30), RATE_LIMITED_LIMIT (20), LOCKED_LIMIT (3),
# FORBIDDEN_LIMIT (50): a count above its limit alerts. METRICS_FILE reads the counters from a file instead (tests).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
# shellcheck source-path=SCRIPTDIR source=backup-alert.sh
. "$ROOT/scripts/ops/backup-alert.sh"

APP_CONTAINER=${APP_CONTAINER:-flowmat-pilot-app-1}
METRICS_URL=${METRICS_URL:-http://127.0.0.1:8081/actuator/prometheus}
DB_CONTAINER=${DB_CONTAINER:-flowmat-pilot-postgres-1}
STATE_FILE=${STATE_FILE:-$ROOT/flowmat_backend/build/login-anomaly.state}
WINDOW_MINUTES=${WINDOW_MINUTES:-60}
FAILED_LOGIN_LIMIT=${FAILED_LOGIN_LIMIT:-30}
RATE_LIMITED_LIMIT=${RATE_LIMITED_LIMIT:-20}
LOCKED_LIMIT=${LOCKED_LIMIT:-3}
FORBIDDEN_LIMIT=${FORBIDDEN_LIMIT:-50}

WHAT="login anomaly check"
cannot_count() { backup_alert "$WHAT" "could not count: $*"; exit 2; }
for limit in WINDOW_MINUTES FAILED_LOGIN_LIMIT RATE_LIMITED_LIMIT LOCKED_LIMIT FORBIDDEN_LIMIT; do
  [[ ${!limit} =~ ^[0-9]+$ ]] || cannot_count "$limit must be a whole number"
done

# 1. Counters: totals since the application started, and when it started.
if [ -n "${METRICS_FILE:-}" ]; then
  METRICS=$(cat "$METRICS_FILE") || cannot_count "METRICS_FILE unreadable"
else
  METRICS=$(docker exec "$APP_CONTAINER" curl -fsS --max-time 20 "$METRICS_URL" 2>/dev/null) \
    || cannot_count "no metrics from $APP_CONTAINER (is the application up?)"
fi
read -r START FAILED RATE LOGIN403 FORBID <<<"$(printf '%s\n' "$METRICS" | awk '
  /^process_start_time_seconds[ {]/ { start = $NF + 0 }
  /^http_server_requests_seconds_count\{/ {
    status = ""; uri = ""
    if (match($0, /status="[^"]*"/)) status = substr($0, RSTART + 8, RLENGTH - 9)
    if (match($0, /uri="[^"]*"/)) uri = substr($0, RSTART + 5, RLENGTH - 6)
    value = $NF + 0
    if (status == "401" && uri == "/auth/login") failed += value
    if (status == "429") rate += value
    if (status == "403") { if (uri == "/auth/login") login403 += value; else forbid += value }
  }
  END { printf "%d %d %d %d %d\n", start, failed, rate, login403, forbid }')"
[ "$START" -gt 0 ] || cannot_count "the metrics have no process_start_time_seconds"

NOW=$(date -u +%s)
mkdir -p "$(dirname "$STATE_FILE")"
save_state() {
  printf '%s %s %s %s %s %s\n' "$NOW" "$START" "$FAILED" "$RATE" "$LOGIN403" "$FORBID" > "$STATE_FILE.part"
  mv "$STATE_FILE.part" "$STATE_FILE"
}

PREV=""
[ -f "$STATE_FILE" ] && PREV=$(head -n 1 "$STATE_FILE")
if ! [[ $PREV =~ ^[0-9]+( [0-9]+){5}$ ]]; then
  save_state
  printf '%s %s: first reading recorded; counts start with the next run\n' "$WHAT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  exit 0
fi
read -r P_TIME P_START P_FAILED P_RATE P_LOGIN403 P_FORBID <<<"$PREV"

# 2. Differences since the last run. A new start time (or a counter that went down) means a restart: count from it.
SINCE=$P_TIME
if [ "$START" != "$P_START" ] || [ "$FAILED" -lt "$P_FAILED" ] || [ "$RATE" -lt "$P_RATE" ] \
  || [ "$LOGIN403" -lt "$P_LOGIN403" ] || [ "$FORBID" -lt "$P_FORBID" ]; then
  P_FAILED=0 P_RATE=0 P_LOGIN403=0 P_FORBID=0
  [ "$START" -gt "$SINCE" ] && SINCE=$START
fi
D_FAILED=$((FAILED - P_FAILED))
D_RATE=$((RATE - P_RATE))
D_FORBID=$((FORBID - P_FORBID))

# 3. Locks: accounts whose lock time moved since the last run. Read-only; only a count comes back.
if [ "$DB_CONTAINER" = none ]; then
  D_LOCKED=$((LOGIN403 - P_LOGIN403))
else
  D_LOCKED=$(docker exec "$DB_CONTAINER" sh -c 'psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' _ \
    "begin read only; select count(*) from users where locked_at >= to_timestamp($SINCE); commit;" 2>/dev/null) \
    || cannot_count "no lock count from $DB_CONTAINER"
  [[ $D_LOCKED =~ ^[0-9]+$ ]] || cannot_count "the lock count is not a number"
fi
save_state

MINUTES=$(( (NOW - SINCE + 59) / 60 ))
SUMMARY="last ${MINUTES}m: login_failed=$D_FAILED/$FAILED_LOGIN_LIMIT rate_limited=$D_RATE/$RATE_LIMITED_LIMIT locked=$D_LOCKED/$LOCKED_LIMIT forbidden=$D_FORBID/$FORBIDDEN_LIMIT"
OVER=()
[ "$D_FAILED" -gt "$FAILED_LOGIN_LIMIT" ] && OVER+=("login_failed")
[ "$D_RATE" -gt "$RATE_LIMITED_LIMIT" ] && OVER+=("rate_limited")
[ "$D_LOCKED" -gt "$LOCKED_LIMIT" ] && OVER+=("locked")
[ "$D_FORBID" -gt "$FORBIDDEN_LIMIT" ] && OVER+=("forbidden")
[ "$MINUTES" -gt $((WINDOW_MINUTES * 3 / 2)) ] && SUMMARY="$SUMMARY (longer than the ${WINDOW_MINUTES}m window: a run was missed)"

if [ "${#OVER[@]}" -gt 0 ]; then
  backup_alert "$WHAT" "over the limit: ${OVER[*]}; $SUMMARY"
  exit 1
fi
printf '%s %s: ok, %s\n' "$WHAT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$SUMMARY"
