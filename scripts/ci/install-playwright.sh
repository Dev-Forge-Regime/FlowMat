#!/usr/bin/env bash
# Installs Playwright's Chromium and its system packages, as `playwright install --with-deps chromium` does, but gives up
# on an attempt that hangs and tries again. Run from flowmat_frontend after `npm ci`.
#
# One attempt has 180 seconds for both halves. In CI runs up to 2026-12-23 the step took 19 s at the median and 40 s at
# the 95th percentile, with a few slow mirrors at 116 to 544 s; three attempts with the pauses and repairs between them
# take at most 11 minutes, so a third failure fails this step before the 15-minute mock E2E job (about 30 s of work ahead
# of it) is cancelled. apt keeps what it has downloaded, so a later attempt starts further on.
#
# The packages are installed by apt as root, which an unprivileged `timeout` cannot signal, so that half runs as
# `sudo timeout`. The browser is downloaded as the runner's own user.
set -uo pipefail

ATTEMPTS=3
LIMIT=${PLAYWRIGHT_INSTALL_LIMIT:-180}
PAUSE=${PLAYWRIGHT_INSTALL_PAUSE:-5}
CLI=${PLAYWRIGHT_CLI:-node_modules/playwright/cli.js}
LOCKS=${PLAYWRIGHT_APT_LOCKS:-/var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock /var/cache/apt/archives/lock}
NODE=$(command -v node)
SUDO=()
[ "$(id -u)" = 0 ] || SUDO=(sudo)

attempt() {
  local started=$SECONDS left
  "${SUDO[@]}" timeout --kill-after=10 "$LIMIT" "$NODE" "$CLI" install-deps chromium || return
  left=$((LIMIT - (SECONDS - started)))
  [ "$left" -ge 1 ] || return 124
  timeout --kill-after=10 "$left" "$NODE" "$CLI" install chromium
}

# A process that outlived its attempt would keep apt's locks and fail the next one. Kills whoever holds them, then
# finishes whatever dpkg was in the middle of.
recover() {
  local lock
  for lock in $LOCKS; do
    [ -e "$lock" ] && "${SUDO[@]}" fuser --kill "$lock" >/dev/null 2>&1
  done
  command -v dpkg >/dev/null && "${SUDO[@]}" timeout --kill-after=10 20 dpkg --configure -a
}

for number in $(seq "$ATTEMPTS"); do
  attempt && exit 0
  status=$?
  echo "::warning::Playwright install attempt $number of $ATTEMPTS failed with exit $status (124 or 137: over ${LIMIT}s)."
  if [ "$number" -lt "$ATTEMPTS" ]; then
    recover
    sleep "$PAUSE"
  fi
done
echo "::error::Playwright could not be installed in $ATTEMPTS attempts."
exit 1
