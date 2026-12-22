#!/bin/bash
# Run only against two isolated iOS simulators and a temporary workerd database.
set -euo pipefail
case "${1:-full}" in
  full) scenario='' ;;
  projects) scenario='Projects' ;;
  alerts) scenario='Alerts' ;;
  returning) scenario='Returning' ;;
  compact) scenario='Projects' ;;
  directors) scenario='Directors' ;;
  *) echo 'Select full, projects, returning, alerts, compact or directors' >&2; exit 1 ;;
esac
compact=no
if [[ "${1:-}" == compact ]]; then
  compact=yes
  if [[ -n "${MARS_QA_HOST:-}" || -n "${MARS_QA_GUEST:-}" ]]; then
    echo 'Compact checks require new temporary simulators.' >&2
    exit 1
  fi
fi
umask 077
cd "$(dirname "$0")/../.."
export EXPO_NO_TELEMETRY=1 CI=1 NODE_ENV=production EXPO_PUBLIC_MARS_BETA=0
export EXPO_PUBLIC_TABLE_URL=http://127.0.0.1:38835
unset EXPO_PUBLIC_APNS_ENVIRONMENT EXPO_OVERRIDE_METRO_CONFIG
if [[ "$scenario" == Alerts ]]; then
  export EXPO_PUBLIC_MARS_BETA=1 EXPO_PUBLIC_APNS_ENVIRONMENT=production
  export EXPO_PUBLIC_TABLE_URL=https://mars-alerts.invalid
  export EXPO_OVERRIDE_METRO_CONFIG="$PWD/tests/native/alerts.metro.cjs"
fi
root="${MARS_QA_OUTPUT:-$PWD/.local/native}"
mkdir -p "$root"
run=$(mktemp -d "$root/results.XXXXXXXX")
echo "Results: $run"
if ! ruby -rxcodeproj -e '' 2>/dev/null; then
  export GEM_HOME="$(brew --prefix cocoapods)/libexec"
fi
ruby tests/native/project.rb
xcodebuild -workspace ios/MarsQA.xcworkspace -scheme MarsQA -configuration Release \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$root/DerivedData" -jobs 5 ARCHS=arm64 ONLY_ACTIVE_ARCH=YES build-for-testing \
  > "$run/build.log" 2>&1 || { tail -20 "$run/build.log"; exit 1; }
spec=("$root"/DerivedData/Build/Products/MarsQA_*.xctestrun)
[[ ${#spec[@]} == 1 && -f ${spec[0]} ]] || { echo "Expected one QA test plan"; exit 1; }
# Fail before launching if the Expo version ignores the simulator resolver
# or if a normal run picked up a cached alerts bundle.
product=MarsTable
if [[ -d ios/Terraformars.xcodeproj ]]; then product=Terraformars; fi
bundle="$root/DerivedData/Build/Products/Release-iphonesimulator/$product.app/main.jsbundle"
if LC_ALL=C grep -aqF 'qa.simulated.installation' "$bundle"; then
  [[ "$scenario" == Alerts ]] || { echo 'Unexpected simulated notification module'; exit 1; }
elif [[ "$scenario" == Alerts ]]; then
  echo 'Missing simulated notification module'; exit 1
fi
reusing=no
host='' guest='' service='' hpid='' gpid=''
cleanup() {
  for pid in "$hpid" "$gpid" "$service"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
  for sim in "$host" "$guest"; do
    if [[ "$reusing" == no && -n "$sim" ]]; then
      xcrun simctl shutdown "$sim" 2>/dev/null || true
      xcrun simctl delete "$sim"
    fi
  done
}
trap cleanup EXIT
trap 'exit 130' INT TERM
node tests/native/service.mjs "$scenario" > "$run/service.log" 2>&1 &
service=$!
for i in {1..60}; do
  if grep -q 'QA service ready' "$run/service.log"; then break; fi
  kill -0 "$service" || { cat "$run/service.log"; exit 1; }
  sleep 0.5
done
grep -q 'QA service ready' "$run/service.log" || exit 1
if [[ -n "${MARS_QA_HOST:-}" && -n "${MARS_QA_GUEST:-}" ]]; then
  reusing=yes
  host=$MARS_QA_HOST
  guest=$MARS_QA_GUEST
  # Reuse only dedicated, previously booted test simulators.
  xcrun simctl list devices | grep -F "Mars QA Host ($host) (Booted)" > /dev/null
  xcrun simctl list devices | grep -F "Mars QA Guest ($guest) (Booted)" > /dev/null
else
  model=com.apple.CoreSimulator.SimDeviceType.iPhone-15-Pro
  if [[ $compact == yes ]]; then model=com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation; fi
  host=$(xcrun simctl create 'Mars QA Host' "$model" "${IOS_RUNTIME:-com.apple.CoreSimulator.SimRuntime.iOS-26-5}")
  guest=$(xcrun simctl create 'Mars QA Guest' com.apple.CoreSimulator.SimDeviceType.iPhone-15-Pro "${IOS_RUNTIME:-com.apple.CoreSimulator.SimRuntime.iOS-26-5}")
  for sim in "$host" "$guest"; do xcrun simctl boot "$sim"; done
fi
for sim in "$host" "$guest"; do xcrun simctl bootstatus "$sim" >> "$run/boot.log"; done
if [[ $compact == yes ]]; then
  for sim in "$host" "$guest"; do
    xcrun simctl ui "$sim" content_size extra-extra-extra-large
    xcrun simctl ui "$sim" content_size | grep -Fx 'extra-extra-extra-large'
  done
fi
play() {
  exec xcodebuild test-without-building -xctestrun "${spec[0]}" \
    -destination "platform=iOS Simulator,id=$2" -parallel-testing-enabled NO -collect-test-diagnostics never \
    "-only-testing:MarsUITests/MarsUITests/test${scenario}$1" -resultBundlePath "$run/$1.xcresult" > "$run/$1.log" 2>&1
}
play Host "$host" & hpid=$!
play Guest "$guest" & gpid=$!
bash tests/native/resume.sh "$host" "$run/Host.log" "$hpid" & watch_host=$!
bash tests/native/resume.sh "$guest" "$run/Guest.log" "$gpid" & watch_guest=$!
failed=0
wait "$hpid" || failed=1
hpid=''
wait "$gpid" || failed=1
gpid=''
wait "$watch_host" "$watch_guest"
for seat in Host Guest; do
  grep -E "Test Case .*test${scenario}$seat.* passed" "$run/$seat.log" || failed=1
done
if [[ "$failed" == 0 && "${MARS_QA_VISUAL:-0}" == 1 && "$scenario" == Projects ]]; then
  python3 tests/native/visual.py "$1" "$run"
fi
exit "$failed"
