#!/usr/bin/env bash
# Checks out the flowmat-compute version in compute/COMPUTE_VERSION and lays this repository's fixtures over its own
# copy, so its tests answer to the fixtures Java writes here.
#
#   scripts/compute/checkout.sh [DIR]      (default: build/flowmat-compute)
#
# Prints DIR. compute.yml and scripts/perf/condition-bench.sh use it.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DIR=${1:-$ROOT/build/flowmat-compute}
REPO=$(sed -n 's/^repository=//p' "$ROOT/compute/COMPUTE_VERSION")
COMMIT=$(sed -n 's/^commit=//p' "$ROOT/compute/COMPUTE_VERSION")
if [ ! -d "$DIR/.git" ]; then
  git init -q "$DIR"
  git -C "$DIR" remote add origin "$REPO"
fi
git -C "$DIR" fetch -q --depth 1 origin "$COMMIT"
git -C "$DIR" checkout -q --force "$COMMIT"
for crate in condition-expression flow-kernel; do
  rm -rf "$DIR/$crate/fixtures"
  cp -R "$ROOT/compute/$crate/fixtures" "$DIR/$crate/fixtures"
done
echo "$DIR"
