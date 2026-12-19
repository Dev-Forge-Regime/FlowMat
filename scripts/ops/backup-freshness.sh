#!/usr/bin/env bash
# Backup freshness check (docs/operations/backup-restore.md §8). Looks at the newest flowmat-*.dump that daily-backup.sh
# left in BACKUP_DIR: it must have been written within MAX_AGE_HOURS and must not be empty. Otherwise it runs
# BACKUP_ALERT_CMD with the reason (backup-alert.sh) and exits non-zero. It catches what daily-backup.sh cannot report
# itself: a cron line that is missing or never runs, a machine that was off, a script killed before its end.
# Reads BACKUP_DIR only; changes nothing.
#
# Run from anywhere:  scripts/ops/backup-freshness.sh
# Settings (environment): BACKUP_DIR (flowmat_backend/build/backups), MAX_AGE_HOURS (26), BACKUP_ALERT_CMD (unset: the
# failure goes to stderr and syslog only).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BACKUP_DIR=${BACKUP_DIR:-$ROOT/flowmat_backend/build/backups}
MAX_AGE_HOURS=${MAX_AGE_HOURS:-26}

# shellcheck source-path=SCRIPTDIR source=backup-alert.sh
. "$ROOT/scripts/ops/backup-alert.sh"
stale() { backup_alert backup-freshness "$*"; exit 1; }

[[ $MAX_AGE_HOURS =~ ^[1-9][0-9]*$ ]] || stale "MAX_AGE_HOURS must be a whole number above 0, not '$MAX_AGE_HOURS'"
[ -d "$BACKUP_DIR" ] || stale "BACKUP_DIR $BACKUP_DIR is not a directory"

# The same names, newest first, that daily-backup.sh keeps; a .dump.part (a failed check) does not count.
NEWEST=$(cd "$BACKUP_DIR" && find . -maxdepth 1 -type f -name 'flowmat-*.dump' -printf '%f\n' | sort -r | head -n 1)
[ -n "$NEWEST" ] || stale "no backup (flowmat-*.dump) in $BACKUP_DIR"

NOW=$(date +%s)
WRITTEN=$(stat -c %Y "$BACKUP_DIR/$NEWEST")
AGE_HOURS=$(( (NOW - WRITTEN) / 3600 ))
[ $((NOW - WRITTEN)) -le $((MAX_AGE_HOURS * 3600)) ] \
  || stale "the newest backup $NEWEST is ${AGE_HOURS} hours old (limit ${MAX_AGE_HOURS}) in $BACKUP_DIR"
[ -s "$BACKUP_DIR/$NEWEST" ] || stale "the newest backup $NEWEST is empty in $BACKUP_DIR"

printf 'ok %s age=%sh size=%sKB limit=%sh\n' "$NEWEST" "$AGE_HOURS" "$(du -k "$BACKUP_DIR/$NEWEST" | cut -f1)" "$MAX_AGE_HOURS"
