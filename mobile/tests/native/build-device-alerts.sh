#!/bin/bash
# Prepare only an isolated QA .app. No device selection, installation,
# automatic profile creation, archive, upload or test execution.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
case "${1:-}" in
  --unsigned) signing=(CODE_SIGNING_ALLOWED=NO) ;;
  --signed)
    : "${MARS_QA_TEAM_ID:?Specify the approved QA team}"
    signing=("DEVELOPMENT_TEAM=$MARS_QA_TEAM_ID" "CODE_SIGN_IDENTITY=Apple Development") ;;
  *) echo 'Choose --unsigned or --signed' >&2; exit 1 ;;
esac
: "${MARS_QA_HOSTNAME:?Specify the private HTTPS hostname for the QA Mac}"
if [[ ! "$MARS_QA_HOSTNAME" =~ ^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$ ]]; then
  echo 'Expected a hostname with no path or port' >&2; exit 1
fi
export EXPO_NO_TELEMETRY=1 CI=1 NODE_ENV=production EXPO_NO_DOTENV=1
export MARS_QA_DEVICE_BUILD=1 MARS_QA_DEVICE_ALERTS=1 EXPO_PUBLIC_MARS_BETA=1
export EXPO_PUBLIC_APNS_ENVIRONMENT=development
export EXPO_PUBLIC_TABLE_URL="https://$MARS_QA_HOSTNAME:38837"
unset EXPO_OVERRIDE_METRO_CONFIG EXPO_PUBLIC_MARS_QA
if ! ruby -rxcodeproj -e '' 2>/dev/null; then
  export GEM_HOME="$(brew --prefix cocoapods)/libexec"
fi
ruby tests/native/project.rb
root="$PWD/.local/phone-alerts/${1#--}"
xcodebuild -workspace ios/MarsAlertsQA.xcworkspace -scheme MarsAlertsQA -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$root" \
  "${signing[@]}" build
