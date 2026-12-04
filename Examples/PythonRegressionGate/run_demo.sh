#!/bin/sh
# End-to-end check of the Python regression gate quickstart.
# Records a baseline, confirms an unchanged run passes, then confirms a run that
# skips the CRITICAL step fails the gate. Exits non-zero if either expectation breaks.
#
# Requires: python -m pip install dprovenancekit   (0.10.0 or later)
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dpk-gate-example.XXXXXX")
trap 'rm -rf "$work"' EXIT HUP INT TERM
cp "$here/agent.py" "$work/"
agent=agent.py
case "${1:-}" in
  --langchain)
    cp "$here/langchain_agent.py" "$work/"
    agent=langchain_agent.py ;;
  "") ;;
  *) echo "Usage: $0 [--langchain]" >&2; exit 2 ;;
esac
cd "$work"
unset DPROV_DB DPK_SIMULATE_REGRESSION

run_approved() {
  decision=$(python "$agent" "$@")
  echo "$decision"
  case "$decision" in
    "Decision: approved"|"Decision: approved  (run "*) ;;
    *) echo "Expected the active account to be approved" >&2; exit 1 ;;
  esac
}

echo "== 1. Record a known-good run and pin it as the baseline"
run_approved
dpk record

echo "== 2. Unchanged agent: the gate should PASS"
run_approved
dpk gate

echo "== 3. Agent skips its CRITICAL verify step: the gate should FAIL"
if [ "$agent" = langchain_agent.py ]; then
  run_approved --skip-check
else
  DPK_SIMULATE_REGRESSION=1 run_approved
fi
status=0
dpk gate > verdict.txt || status=$?
cat verdict.txt
if [ "$status" -ne 1 ] || ! grep -q 'CRITICAL step removed:.*verify_account_status' verdict.txt; then
  echo "Expected exit 1 and a verdict naming the removed verify_account_status step" >&2
  exit 1
fi

echo "OK: baseline passed and the skipped-step regression was blocked."
