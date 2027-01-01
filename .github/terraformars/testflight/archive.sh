#!/bin/bash
set -euo pipefail
tools="$PWD/.github/terraformars/testflight"
cd "$RUNNER_TEMP/tf-mobile"
case "$1" in
  unsigned) flags=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO) ;;
  signed) flags=("TF_TEAM=${TF_TEAM:?}" "TF_PROFILE=${TF_PROFILE:?}") ;;
  *) exit 1 ;;
esac
unset EXPO_PUBLIC_MARS_QA ENABLE_PACKAGER ENTRY_FILE EXPO_OVERRIDE_METRO_CONFIG
export NODE_ENV=production
archive="$RUNNER_TEMP/Terraformars.xcarchive"
xcodebuild -quiet -workspace ios/Terraformars.xcworkspace -scheme Terraformars \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath "$RUNNER_TEMP/DerivedData" -archivePath "$archive" \
  -jobs 4 ARCHS=arm64 "${flags[@]}" archive
python3 "$tools/verify.py" archive
if [[ $1 == signed ]]; then
  xcodebuild -quiet -exportArchive -archivePath "$archive" \
    -exportOptionsPlist "$RUNNER_TEMP/export.plist" -exportPath "$RUNNER_TEMP/export"
  python3 "$tools/verify.py" ipa
fi
