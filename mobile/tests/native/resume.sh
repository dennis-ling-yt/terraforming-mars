#!/bin/bash
# Some headless Xcode 26 runs fail to attach Instruments after starting the
# runner suspended. Only continue stopped test processes in this run's own
# simulator after the diagnostic, never a running app or a physical device.
set -eu
sim=$1
log=$2
builder=$3
while kill -0 "$builder" 2>/dev/null; do
  sleep 2
  if ! grep -q 'DTServiceHubClient failed to bless service hub for simulator' "$log" 2>/dev/null; then continue; fi
  if grep -qE 'TEST EXECUTE|Test Suite .Selected tests. (passed|failed)' "$log"; then break; fi
  xcrun simctl spawn "$sim" launchctl list | awk '/UIKitApplication:com.dennisling.marstable.qa(\.tests\.xctrunner)?\[/{print $1}' |
    while read -r pid; do
      if [[ "$pid" =~ ^[0-9]+$ ]] && ps -p "$pid" -o state=,comm= | grep -Eq "^T.*$sim.*(MarsUITests-Runner|/MarsTable|/Terraformars)$"; then
        sleep 0.5
        if ps -p "$pid" -o state=,comm= | grep -Eq "^T.*$sim.*(MarsUITests-Runner|/MarsTable|/Terraformars)$"; then
          kill -CONT "$pid"
          echo "Resumed suspended QA process in $sim"
        fi
      fi
    done
done
