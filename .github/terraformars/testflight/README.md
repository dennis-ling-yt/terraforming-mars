# TestFlight for Terraformars

In GitHub Actions select **Terraformars TestFlight → Run workflow → main**.

- **rehearse** builds an unsigned iPhone archive without any Apple credentials. It also runs for same-repository pull requests that change this automation.
- **friends** validates the latest main, signs and checks the app, uploads it and requests TestFlight review and automatic notification for the existing Friends group. It does not submit to App Review for the App Store, change discoverability or expire any builds. Verify external availability in App Store Connect after Apple processes the request.
- **Daily** checks at 01:37 UTC when enabled. It compares the full changes since the last successful Friends deployment, skips tests, docs and server-only changes and requires a previous successful manual shipment. A failed or incomplete upload needs investigation before another run. A series of merges yields one candidate. With no changes, schedule a manual refresh before the current TestFlight build expires at 90 days.

These builds are self-contained. They share the hosted accounts, games, invite flow, production notifications and universal links. The build number is 11 plus this workflow's run number. Skipped numbers are normal. A fresh run gets a new number. Never reuse a workflow run for distribution. Coordinate any uploads outside Actions to avoid collisions. The existing Build 11 OTA channel is independent. New automated builds do not consume OTA updates. They get new features through TestFlight.

## Owner setup

1. Restrict the GitHub environment `terraformars-testflight` to branch `main` only. Treat every workflow change on main as trusted code with access to the credentials. Keep the repository variable `TERRAFORMARS_TESTFLIGHT` unset while configuring. No credentials belong in the repository, artifacts or job logs.
2. Install environment secrets `TF_P12_BASE64` (a password-protected Apple Distribution certificate and private key in PKCS#12 format), `TF_P12_PASSWORD`, and `TF_PROFILE_BASE64` (the matching App Store distribution profile for com.dennisling.marstable with Push Notifications and Associated Domains). Encode the two files as single-line base64. Renew both before expiry.
3. Use a Terraformars-only App Manager's individual App Store Connect API key for external testing. Add `TF_KEY_ID` and `TF_KEY_BASE64` (the complete .p8 encoded as single-line base64). Do not supply an issuer ID or an APNs key. Keep the Friends group and beta review information current in App Store Connect.
4. After authorization, set the repository variable to `manual` and run **friends**. Confirm its exact build number under Friends, test an upgrade and verify push delivery. Switch the variable to `daily` for automatic batching. To pause future uploads, remove the variable and check for any in-flight jobs.
5. If Apple has already received a build when a job stops, check its status first. Complete distribution of that build in TestFlight if possible. A new run creates another build. Check for a pending beta review before submitting additional builds.

The GitHub-hosted Mac uses Xcode 26.6, CocoaPods and the runner's Fastlane. Signing material is installed only after dependency installation. The distribution profile and temporary keychain are removed before Fastlane gets the API key. The archive, IPA and credentials are never uploaded as GitHub artifacts.
