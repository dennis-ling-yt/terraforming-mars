# Terraformars private beta

The signed iPhone app, iOS Simulator app and local Expo preview use the same hosted accounts and games. The Node server and local Cloudflare pilot use separate data. Keep the workspace together so the launchers can find the prepared tools.

## Play

1. Ask the host for the shared invite word. Everyone in the group can use the same four- or five-letter word. Capitalization does not matter.
2. Open Terraformars on your iPhone. Enter the word in **Invite word** when creating your account. Choose a username and a unique password of 12–128 characters. Keep the password in a password manager. If you forget your password, ask the host privately for a one-time link. You can also sign up in the local preview by running Start-Mars-Table-Beta.command and opening http://127.0.0.1:8090, then sign in on the phone. Stop any local pilot on the same port first.
3. Once everyone has registered, create a table and invite the other players by username. Accept invitations in My games. Updated apps watch for invitations and turns while open and catch up when reopened. On older servers the app checks every 15 seconds. The web preview keeps the session in memory and requires a new login on reload. iOS uses SecureStore. Server sessions expire after 30 days.
4. On an iPhone using TestFlight or a signed development build, open Settings, enable Turn notifications and tap Allow. Choose one reminder after 12, 24 or 48 hours, or turn reminders off. Quiet hours defer alerts from 10 pm until 8 am local time. You can mute individual games. Use Refresh to check for turns at any time. The Mac can be off while games are waiting.

With the updated iOS client, an active notification setting is remembered on this iPhone for the last opted-in account. After session expiration, signing in again with the same username restores alerts if iOS still permits them. A temporary registration failure retries on the next foreground event. Recovery preserves existing quiet hours and reminders. Signing out deliberately or turning off alerts clears recovery. Older clients that never recorded an opt-in need to enable alerts in Settings once if their session has already expired.

## Reset a forgotten password

Confirm the player's identity and exact username in an existing private conversation. Whoever holds the link can choose a new password. Never put it in a shared channel, issue, log or ticket. The shared invite word cannot authorize a reset.

On the configured host Mac, from `mobile/cloudflare`, run `node owner-reset.mjs issue USERNAME`. Paste the clipboard into the player's private conversation. The host tool prints only the username and expiry. Reissuing replaces that player's previous link. To cancel a link, run `node owner-reset.mjs revoke USERNAME`. If the copy or delivery fails, issue a fresh link.

The player opens the link in Safari, checks the username, and enters the same new password twice. The link expires 24 hours after issuance. Opening or previewing it does not consume the link. If you refresh and the page requests the full link, return to the original message. After saving, sign in again in Terraformars and check notification settings. Games, pending moves and preferences stay with the account. Existing sessions and device registrations are removed.

### One-time host setup

After the reviewed Worker deployment, use the authorized Mac with Wrangler on PATH and signed in to the account that hosts mars-table-beta. With deployment and credential approval, run `node owner-reset.mjs setup`. This creates a private local key in the user's Application Support folder and deploys only its digest as the Worker secret `MARS_RESET_HOST_HASH`. Keep the key outside the repo and out of logs. A repeat setup reuses the same local key. Leave the secret unset to disable issuance and redemption. Revoking a link does not change the player's current password.

## Change the invite word

The word is easy to guess. Anyone who learns it can create an account. Joining a private game still requires an invitation to that username.

On the host Mac, run Create-Mars-Table-Invite.command and type `create` only when you want to replace the word. The tool updates the Worker secret with the new digest and shows the verified word in a Mac dialog. Share it verbally. The previous word stops working for signup. Existing accounts and games are unchanged.

## Build and verify

With the game engine and mobile dependencies built, run these commands from mobile/cloudflare using Node 26.

```sh
npm ci
npm test
node build-beta.mjs
wrangler deploy --config wrangler.beta.jsonc --no-bundle --dry-run
```

Run `node check-beta.mjs` from `mobile/cloudflare` to check the deployed release on demand. It sends one public GET to `/health` with a ten-second timeout. A failed HTTP request, unexpected service or release, or missing no-store policy exits unsuccessfully. This check covers public reachability and release identity only. Use the multiplayer suite for storage and gameplay checks and a separately approved device run for real notification delivery.

The beta bundle lives under mobile/.local/beta. Set EXPO_PUBLIC_MARS_BETA=1 and EXPO_PUBLIC_TABLE_URL to the HTTPS Worker origin when building the client. Only the local workerd configuration binds MARS_LOCAL to pilot. Never enable that binding in a hosted deployment. The browser preview origin is http://127.0.0.1:8090.

A release must preserve the existing Directory and Table bindings and migration history. Set MARS_RELEASE to a fresh release identifier. Verify the intended account and live version before deploying. Check GET /health and recover a two-seat test game across releases. Do not replace the directory or reset the Durable Objects to work around a compatibility error.

The account directory stores salted password verifiers, session digests, consumed invite digests, device registrations and memberships. Each table saves state and pending decisions separately. The rules compatibility ID in checkpoint.mjs is distinct from the deployment version. Compatible version 1 saves upgrade on the next accepted move. For incompatible card, rule or replay changes, preserve the compatible engine or supply a tested migration before rollout. A 503 compatibility failure protects the previous save and requires operator intervention.

## Investigating gameplay and delivery failures

The proposed Worker configuration enables Workers Logs and disables invocation logs and traces. After deployment, filter the Worker's logs for `service` equal to `mars-table`. Group by `event` and use `game` to follow a single table. The application emits a table UUID, failure category and selected fields such as seat count, generation, notification kind and attempt number. It omits player names, device tokens, session data, exception text, cards and move contents. Cloudflare may attach its own platform metadata.

- `no_pending_decision` means the table is unfinished, everyone joined and no seat owes a required decision. This is checked on writes and lobby reads. A player taking days to answer is normal.
- `move_rejected` means validation rejected a move. Check for repeat failures on the same game. `move_failed` and `table_unavailable` warrant checking Worker errors. Stale replies (409) are expected and excluded.
- `incompatible_save` means recovery could not reproduce a saved decision. Preserve the save and check the rules version before deploying a compatible build.
- `push_retry` indicates a retryable delivery problem. `push_exhausted` means the last attempt failed. `push_registration_removed` means an installation became invalid. `push_rejected` means the provider rejected delivery. `alarm_failed` indicates the table failed to obtain a delivery result. Inspect subsequent events for the same game before taking action.
- `prepare_failed` means the finished views of a table could not be made ready or stored after an answer. The game itself is saved and works. It only answers more slowly until its object restarts.
- `record_failed` means the game was saved but its copy will be missing one or more decisions. The copy marks the gap.

These are diagnostic events. They do not page anyone, poll dormant tables or send extra pushes. The public health endpoint does not expose them.

## Apple delivery

The Worker routes each opted-in installation by its signed app environment and bundle ID. Development builds use the Apple sandbox. TestFlight uses production. Both use `com.dennisling.marstable`. Keep `MARS_ENABLE_APNS=yes`, `MARS_APNS_ENVIRONMENT=development` and `MARS_ENABLE_PRODUCTION_APNS=yes` for simultaneous delivery. Disabling the first flag stops both environments.

Store the shared team ID in `MARS_APNS_TEAM_ID`. The sandbox uses `MARS_APNS_KEY_ID` and `MARS_APNS_PRIVATE_KEY`. The related production key uses `MARS_APNS_PRODUCTION_KEY_ID` and `MARS_APNS_PRODUCTION_PRIVATE_KEY`. Keep these in Worker secrets. Preserve `MARS_INVITE_HASH` and both Durable Object bindings. Never include private keys in client builds, source or logs.

Set `EXPO_PUBLIC_APNS_ENVIRONMENT` to `development` for a development installation and `production` for TestFlight. Check the final exported app’s signature and `aps-environment` entitlement after distribution signing. The app checks the profile when available. Keep the existing marketing icon.

After Beta App Review, check that the build status is **Testing** in App Store Connect. For manual distribution, select **TestFlight → iOS → Notify Testers** for the approved build. Share the TestFlight link separately from the signup word. Verify real alert delivery, opt-out, tap routing and cancellation with separate permission for each physical-device test. A response from Apple confirms acceptance only. A missing provider response may cause a retry.

## Optional iPhone corrections

For Build 7 follow the [shared GitHub publishing instructions](../../.github/terraformars/README.md#friends-iphone-updates). Build 6 has no update receiver. The app checks after sign-in, downloads an approved correction and applies it on a later cold start. Switching apps or taking a turn never forces a reload. Online games still need a connection.

Keep the group private. [Apple guidelines 2.2 and 2.5.2](https://developer.apple.com/app-store/review/guidelines/) expect TestFlight apps to be intended for public release and restrict downloaded code that changes features or functionality. Confirm a permitted route before enabling anything. For permanent private use, evaluate [registered devices under section 7.3](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/), signing renewals and permission for these corrections. For an eligible beta, enable Automatic Updates in TestFlight for full installs. Replace the build within [90 days of upload](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/) even with corrections. Keep the normal review process, including significant beta updates.

### Historical Mac-only prototype

The following setup, publishing commands and capacity estimates apply only to the earlier local prototype. Do not use these commands with the shared publisher or its production storage.

### One-time setup and each native replacement

1. Confirm distribution rights, owner approval, Apple signing access, production push and free capacity. Beta-10 lacks the update routes. For the separately approved pilot follow [the protected Worker setup](../../.github/terraformars/README.md). Verify the service version, a grant from `POST /ios/grant` for a pilot session and HTTP 403 for a signed-in nonmember. During the pilot avoid merges requiring a new native build, including root dependencies, shared rules and server code. Limit access to that pilot until a phone stages and cold-launches a real approved correction. A grant lasts up to ten minutes and needs a live session. Revocation blocks future downloads but cannot erase installed files.
2. On the trusted Mac generate an app-only RSA key of at least 2048 bits and a matching [Expo certificate](https://docs.expo.dev/eas-update/code-signing/) with digital signature and code signing usage. Keep the key in the login Keychain and require confirmation for every read. Never allow unattended access. Supply only the public certificate as `mobile/ios-updates.pem` to both clean builders. Disable delivery on suspected compromise. Rotate before expiry or after compromise with a new signed build and runtime.
3. Land the reviewed tooling first. Confirm the next unused build above 6 in App Store Connect including in-flight uploads and pin it in `mobile/app.json`. Keep main at that revision until both builds and the records below are verified. If it moves, restart together. Use Node 26, `MARS_IOS_UPDATES=1`, `EXPO_NO_DOTENV=1`, `EXPO_PUBLIC_MARS_BETA=1`, `EXPO_PUBLIC_APNS_ENVIRONMENT=production` and `EXPO_PUBLIC_TABLE_URL=https://mars-table-beta.dennislingyt.workers.dev`. Leave QA unset. Run Expo iOS prebuild in a fresh checkout with locked dependencies, install pods and archive Release. Set `manageAppVersionAndBuildNumber` to false when exporting. Before upload verify the exported IPA signature, original team and bundle ID, build number, production push entitlement, embedded bundle and offline launch. In Expo.plist verify the certificate fingerprint, recovery enabled, beta URL ending in `/ios/manifest`, runtime `terraformars-ios-<build>`, checks NEVER and launch wait zero.
4. In another credential-free clone of the friend fork main run `npm ci` and `node scripts/prepare-ios-update.mjs` from mobile. Transfer only the read-only export. Install reviewed copies of `mobile/scripts/ios-release.mjs`, `mobile/scripts/ios-automatic.mjs` and `.github/terraformars/release.mjs` with the same relative paths in a new private directory outside all checkouts. From its mobile/scripts directory run `node ios-release.mjs inspect <export-directory>`. Check the record against the exact trusted source and installed build. Confirm the isolated export needs no extra Metro or Babel configuration, npm settings or install scripts. Save its verified `record` object as `record.json`, and the public certificate as `ios-updates.pem`. Initialize `published.json` with `commit` set to the verified revision, `runtimeVersion` from the record and `createdAt` set to the build time in Unix milliseconds. Wait for any running job to finish and unload the previous LaunchAgent before replacing a build. Keep one publishing Mac. Never mix records across builds.
5. Use the login Keychain, the publisher’s macOS account name, services `claude-local-terraformars-account` (account ID), `claude-local-terraformars-namespace` (namespace ID), `claude-local-terraformars-kv` (dedicated KV read/write token) and `claude-local-terraformars-signing` (single-line base64 of the private PEM). Verify the signing item prompts on every access. Never put credentials in arguments, files, logs or CI. KV permissions can cover an entire account. If any unrelated namespaces are exposed, leave delivery off and ship native builds.
6. Use a clean environment with Node 26, Homebrew OpenSSL 3 and a trusted Docker engine supporting linux/amd64. From the installed mobile/scripts directory run `git init --bare mirror.git` then `git --git-dir=mirror.git fetch --no-tags https://github.com/dennis-ling-yt/terraforming-mars.git refs/heads/main:refs/remotes/origin/main` once to seed history. Schedule preparation only after approval. Run the following once from that directory as the logged-in publisher. The job checks every 15 minutes while the Mac is awake and logged in. Check its last exit with `launchctl print "gui/$(id -u)/terraformars.prepare"` and run prepare directly to diagnose a hold. Regenerate and reload the plist after upgrading Node or moving Docker. Stop with `launchctl bootout "gui/$(id -u)/terraformars.prepare"` and remove the plist to prevent a restart at login.

```sh
plist="$HOME/Library/LaunchAgents/terraformars.prepare.plist"
node ios-automatic.mjs agent | plutil -convert xml1 -o "$plist" - && launchctl bootstrap "gui/$(id -u)" "$plist"
```

### Release an approved correction

- Run `node ios-automatic.mjs prepare` to see the latest report. The scheduled job checks the same main push, workflow attempt, validation and live Worker ancestry. It exports only the approved mobile input set in a disposable container. No publisher credentials enter the container. Inspect and test the staged `export` as data in isolation. Never run candidate code on the signing host.
- Review both links. Use `git --git-dir=mirror.git diff --no-renames <from> <commit>` for the full installed and previous comparisons. Only wording, presentation fixes and licensed artwork preserving behavior qualify. Ship features, changed rules, storage, dependencies, native changes and uncertain changes in a new native build. A change to release machinery also requires review and a new baseline.
- Verify membership, current account limits, recovery reserve and KV scope. Use the dashboard or a dated owner allocation that covers other traffic and retries. Confirm actual plan compatibility with the Worker CPU setting. Stop if usage or zero incremental cost is uncertain. Put `/opt/homebrew/opt/openssl@3/bin` first in `PATH` and confirm `openssl version` reports OpenSSL 3. From the protected directory run `node ios-automatic.mjs approve <commit:digest> <remaining-bytes> <remaining-writes>` with the report’s exact pair. Check the displayed revision, digest, workflow attempt, previous release and service. Confirm the prompt and allow Keychain access once. Approval expires in ten minutes. Signing, upload, verification and publication then run automatically.
- If a release stops, establish that no publisher is running before removing a stale `publishing` lock. Check its PID and action and wait for any remaining container to exit. Reconcile pending.json and any pending.json.next against storage and remaining quota. The assets phase cannot publish. For the manifest phase wait for propagation and verify the signed manifest and timestamp before promoting the pending record or discarding an uncommitted attempt. Clear the reconciled pending files before retrying.
- The publisher checks main again after writing and verifying each file, then writes the signed manifest last. Accounting for [KV propagation](https://developers.cloudflare.com/kv/concepts/how-kv-works/), a missing file or failed signature leaves the last working app in place. Allow for propagation and check usage before retrying. Confirm a group test phone can stage and cold-launch the correction. For early launch failures, [Expo recovery](https://docs.expo.dev/eas-update/error-recovery/) can return to cached or embedded code. After first render, approve and publish a tested revert on main with a newer timestamp. A reviewed revert restoring all client source to the native baseline can use the reserve even if rebuilding changes the output bytes. It still needs approval of the exact new digest. If main now requires a native build or the app cannot sign in or check again, replace it with a corrected native build and new runtime. Preserve installed saves.

### Capacity

Use local builds and signing. There are no hosted build minutes or hosted signing fees. Check current shared account usage before each release. Do not enable on a metered account without guaranteed zero incremental cost. Do not upgrade a plan.

- [KV Free](https://developers.cloudflare.com/kv/platform/pricing/) allows 1 GB stored, 25 MiB per value, 1,000 writes and 100,000 reads daily. A measured iOS export used 3.1 MB across 69 files, plus a manifest. Publishing uses 140 Cloudflare API requests including the namespace check, 70 writes and 69 verification reads. Reserve at least 140 writes and twice the storage, or more if the native export is larger. Shared content is keyed by hash per build. Each release renews assets for 92 days and its manifest for 90 days. Include older versions in storage estimates. Allow for the [API request limit](https://developers.cloudflare.com/fundamentals/api/reference/limits/) of 1,200 per five minutes.
- Each check uses a grant and manifest request. A full download of that export uses up to 71 requests each to the [Worker](https://developers.cloudflare.com/workers/platform/pricing/) and [Directory](https://developers.cloudflare.com/durable-objects/platform/pricing/), plus 70 KV reads. Allow for retries and existing games. Free limits include 100,000 daily requests each, 10 ms Worker CPU per invocation and 13,000 GB-seconds of Durable Object duration per day. Check database usage too. If capacity is unclear, leave delivery off.
