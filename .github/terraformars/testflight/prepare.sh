#!/bin/bash
set -euo pipefail
python3 .github/terraformars/testflight/stage.py "$1"
cd "$RUNNER_TEMP/tf-mobile"
npm ci --include=dev --no-audit --no-fund
./node_modules/.bin/expo prebuild --platform ios --no-install
cd ios
pod install
