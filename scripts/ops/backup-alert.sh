# shellcheck shell=bash
# Sourced by daily-backup.sh and backup-freshness.sh (docs/operations/backup-restore.md §8); not run on its own.
#
# backup_alert WHAT REASON tells a person that WHAT failed. The one-line message always goes to stderr. When
# BACKUP_ALERT_CMD is set, it is run by bash with the line on its standard input and as its first argument ($1); §8 of
# the document has an example that uses the machine's own mail command.
# Without BACKUP_ALERT_CMD, or when the command fails, the line also goes to syslog (logger, tag flowmat-backup) where
# there is one. The caller still exits non-zero: an alert never turns a failure into a success.
# BACKUP_ALERT_TIMEOUT (60 seconds) stops a command that hangs, where the timeout command exists.

backup_alert() {
  local line
  line="flowmat $1 FAILED on $(hostname 2>/dev/null || echo unknown-host) at $(date -u +%Y-%m-%dT%H:%M:%SZ): $2"
  line=${line//$'\n'/ }
  printf '%s\n' "$line" >&2
  if [ -n "${BACKUP_ALERT_CMD:-}" ]; then
    local runner=() status=0
    command -v timeout >/dev/null 2>&1 && runner=(timeout "${BACKUP_ALERT_TIMEOUT:-60}")
    printf '%s\n' "$line" | "${runner[@]}" bash -c "$BACKUP_ALERT_CMD" backup-alert "$line" || status=$?
    [ "$status" = 0 ] && return 0
    printf 'alert command failed (exit %s); the failure is only in this log and syslog\n' "$status" >&2
  fi
  if command -v logger >/dev/null 2>&1; then
    logger -t flowmat-backup -p user.err -- "$line" 2>/dev/null || true
  fi
}
