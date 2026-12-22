# Terraformars private beta

The signed iPhone app, iOS Simulator app and local Expo preview use the same hosted accounts and games. The Node server and local Cloudflare pilot use separate data. Keep the workspace together so the launchers can find the prepared tools.

## Play

1. Ask the host for the shared invite word. Everyone in the group can use the same four- or five-letter word. Capitalization does not matter.
2. Open Terraformars on your iPhone. Enter the word in **Invite word** when creating your account. Choose a username and a unique password of 12–128 characters. Keep the password in a password manager. The beta has no password reset flow. You can also sign up in the local preview by running Start-Mars-Table-Beta.command and opening http://127.0.0.1:8090, then sign in on the phone. Stop any local pilot on the same port first.
3. Once everyone has registered, create a table and invite the other players by username. Accept invitations in My games. Updated apps watch for invitations and turns while open and catch up when reopened. On older servers the app checks every 15 seconds. The web preview keeps the session in memory and requires a new login on reload. iOS uses SecureStore. Server sessions expire after 30 days.
4. On an iPhone using TestFlight or a signed development build, open Settings, enable Turn notifications and tap Allow. Choose one reminder after 12, 24 or 48 hours, or turn reminders off. Quiet hours defer alerts from 10 pm until 8 am local time. You can mute individual games. Use Refresh to check for turns at any time. The Mac can be off while games are waiting.

With the updated iOS client, an active notification setting is remembered on this iPhone for the last opted-in account. After session expiration, signing in again with the same username restores alerts if iOS still permits them. A temporary registration failure retries on the next foreground event. Recovery preserves existing quiet hours and reminders. Signing out deliberately or turning off alerts clears recovery. Older clients that never recorded an opt-in need to enable alerts in Settings once if their session has already expired.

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

These are diagnostic events. They do not page anyone, poll dormant tables or send extra pushes. The public health endpoint does not expose them.

## Apple delivery

The Worker routes each opted-in installation by its signed app environment and bundle ID. Development builds use the Apple sandbox. TestFlight uses production. Both use `com.dennisling.marstable`. Keep `MARS_ENABLE_APNS=yes`, `MARS_APNS_ENVIRONMENT=development` and `MARS_ENABLE_PRODUCTION_APNS=yes` for simultaneous delivery. Disabling the first flag stops both environments.

Store the shared team ID in `MARS_APNS_TEAM_ID`. The sandbox uses `MARS_APNS_KEY_ID` and `MARS_APNS_PRIVATE_KEY`. The related production key uses `MARS_APNS_PRODUCTION_KEY_ID` and `MARS_APNS_PRODUCTION_PRIVATE_KEY`. Keep these in Worker secrets. Preserve `MARS_INVITE_HASH` and both Durable Object bindings. Never include private keys in client builds, source or logs.

Set `EXPO_PUBLIC_APNS_ENVIRONMENT` to `development` for a development installation and `production` for TestFlight. Check the final exported app’s signature and `aps-environment` entitlement after distribution signing. The app checks the profile when available. Regenerate the opaque marketing icon from the mobile directory with `node scripts/icon.cjs`.

After Beta App Review, check that the build status is **Testing** in App Store Connect. For manual distribution, select **TestFlight → iOS → Notify Testers** for the approved build. Share the TestFlight link separately from the signup word. Verify real alert delivery, opt-out, tap routing and cancellation with separate permission for each physical-device test. A response from Apple confirms acceptance only. A missing provider response may cause a retry.
