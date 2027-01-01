# Terraformars for iPhone

React Native and Expo client based on Terraforming Mars revision [b2783365](https://github.com/dennis-ling-yt/terraforming-mars/tree/b27833656df8b781a9e5010c6b7c7b7594dc2a3b). The server remains in charge of the rules. The mobile app reads the server’s decisions and submits choices with the current request identifier.

For TestFlight installation, account setup and Apple push delivery, see the [hosted beta guide](cloudflare/BETA.md). The local servers below have separate storage and notification behavior.

## Try the local Cloudflare pilot

The pilot runs the rules inside Cloudflare's local `workerd` runtime. It uses its own throwaway accounts, game data and simulator sign-in. The original Node services remain available below. Keep both on loopback. No Cloudflare login or Apple keys are needed.

On the prepared Mac, run **Start-Mars-Table.command** next to the repository. Keep it in that folder. It uses the local toolchain and the exported Expo app. Wait for the Terminal message, then open http://127.0.0.1:8090 in two tabs or use one tab and the pilot simulator app. The browser and simulator connect to port 38789. The simulator build targets Apple Silicon and uses the same app identifier as the previous build, so installing it replaces that app on the selected simulator.

1. Register a different test username in each tab. Use a unique throwaway password of at least 12 characters. The pilot does not import existing accounts.
2. Open **Settings** and enable **Simulated alerts** for each test account. Turn off quiet hours if you want an immediate test during the night.
3. Create a table in one tab. Invite the other username without the @. Accept the invitation when it appears in **My games** in the second tab. Choose the opening cards for one seat and submit.
4. Leave the second seat open. Press Control+C in Terminal, start the launcher again, and wait for it to be ready. Submit the second seat's choices. A submitted choice survives a restart. Unsubmitted selections survive returning to the lobby and reopening the same decision in this app session. Sign-out, a new decision, or closing the app clears them. Reloading a browser tab requires signing back in.
5. Moves and turns update automatically while the table is open and when you return to the app. **Refresh** still works at any time. In **Settings**, open a record under **Recent simulations** to return to its table. Press Control+C when finished.

### Rebuild the pilot

From the repository root with Node 26, run the following commands. Skip the first three if the engine is built and mobile dependencies are installed.

```sh
npm ci
npm run build
npm --prefix mobile ci
cd mobile
npm --prefix cloudflare ci
EXPO_PUBLIC_TABLE_URL=http://127.0.0.1:38789 npx expo export -p web --output-dir .local/pilot-web
node cloudflare/local.mjs --preview
```

For the backend alone, run `npm --prefix cloudflare start` from `mobile/`. Set the same `EXPO_PUBLIC_TABLE_URL` when bundling a new simulator build. Run `npm --prefix cloudflare test` to exercise the engine, account and invitation flow, competing moves, restart recovery and a real local alarm with an accelerated reminder. The tests use temporary storage.

### What the pilot demonstrates

Each table has a SQLite-backed Durable Object. It saves a game checkpoint, the subsequent choices needed to restore a multi-step action, and the decision ID for each player. One person's submission can leave another person's valid decision open. Repeating an accepted submission returns HTTP 409. The directory holds usernames, sessions, preferences and table memberships. The local data stays under `mobile/.local/cloudflare/data/`. Keep that directory private.

The table saves the pending reminders as part of the move and schedules its earliest alarm. The pilot records simulated deliveries per account, with one optional reminder after 12, 24 or 48 hours. Muting, quiet hours and answered decisions affect these records. No Apple push requests are sent. While the local runtime is stopped, it cannot process alarms. Due work can resume when it restarts. There is no periodic game scan or extra Node game service.

This is a local prototype. Keep test games on the same rules build. Checkpoint detection still depends on specific engine prompts. Undo and the original server's statistics are disabled. Table creation and directory registration are separate writes. An interruption between them could leave an unlisted table. A failed settings update may take another lobby or table request to reach every game. Hosted resource limits, migration between engine versions and direct Apple delivery need separate validation.

### Check Apple push transport locally

From `mobile/cloudflare/`, run `npm run probe:transport` with Node 26 and OpenSSL 3 or newer on the path. The script creates a temporary certificate and a separate test signing key. A loopback server records the HTTP version, TLS version and negotiated protocol for the existing Node sender and a local Worker sending the same synthetic turn payload. It checks the payload and headers. It never contacts Apple or changes the system trust store.

The normal command succeeds when it finishes measuring both requests. Use `npm run probe:transport -- --require-http2` to require HTTP/2 from the local Worker. In the pinned local runtime, Node negotiated HTTP/2 and Worker fetch used HTTP/1.1. The latter does not meet [Apple's provider requirements](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns). [Cloudflare documents its HTTP/2 module as a stub](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-nodehttp2-module). A deployed Worker can use a different outbound path. A hosted protocol check needs separate approval.

A response from Apple's sandbox would establish reachability only. Before enabling live notifications, bind each device registration to its authenticated installation, require explicit opt-in, and recheck the decision and preferences at dispatch. Save pending sends and retries separately from simulation history. Measure acceptance by Apple separately from receipt and opening on a phone.

## Run the original Node backend from a fresh checkout

Use Node 26 for both packages, including the engine’s native SQLite dependency. From the repository root, install each lockfile and build the game.

```sh
npm ci
npm run build
cd mobile
npm ci
npm run local
```

Keep that terminal open. The launcher starts the game engine on 127.0.0.1 port 38786 and the account service on port 38787. It saves local games and accounts under the ignored `mobile/.local/` directory. The launcher links the engine’s build and assets folders into this directory so the web client can use the same files. Press Ctrl+C to stop both services. Use test usernames and throwaway passwords. Keep the game engine and the development account service on loopback.

### iOS simulator

With Xcode and CocoaPods installed on a Mac, run these commands in a second terminal from `mobile/`.

```sh
npx expo prebuild --platform ios --no-install
(cd ios && pod install)
```

Use `ios/Terraformars.xcworkspace` and the Terraformars scheme with the Release configuration and an iPhone simulator destination. Use local simulator signing so the app can access Keychain. The default service URL points to the Mac. A physical device needs a reachable HTTPS gateway, device signing and an approved bundle identifier.

### Two-player browser preview

From `mobile/` in another terminal, serve the exported app on the origin allowed by the gateway.

```sh
npx expo export -p web
python3 -m http.server 8090 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8090 in two tabs. Create a different account in each. On the host account, create a table using the other username. Refresh the second lobby and accept. Both players can make their opening choices separately. After signing out, sign back in to recover your games. Web sessions last only in the open page. The native client uses Expo SecureStore.

On iPhone, launching without a connection keeps the saved sign-in and offers **Try again**. Returning to the foreground after a failed launch also retries. These attempts only load the lobby. They never repeat a move. If the server reports an expired session, the app asks the player to sign in again.

## Verification

After building the repository root and installing both packages, run these commands in `mobile/`. The integration tests use temporary databases, synthetic accounts and local listeners. No real alerts are sent.

```sh
npm run typecheck
npm test
npm run test:integration
```

The restart regression test verifies that the server restores one player's submitted starting cards while another player is still choosing. The two-account test verifies seat ownership, invite acceptance, alert cancellation, rejection of stale choices, a game process restart, account sign-in, activity and both submitted opening hands. A simulated clock takes two accounts through quiet hours and several days of gateway restarts. It checks that a delayed first alert starts a full reminder interval and that answering a turn cancels the reminder.

After installing the local Worker dependencies with `npm --prefix cloudflare ci`, run `npm run test:multiplayer`. It plays six local games to completion, covering three, four and five players with drafting both on and off. Each game uses the mobile decision encoder, a controlled opening deal, real Worker requests and temporary storage. It checks a lost opening response, a pending Asteroid target, competing Hired Raiders targets on two sessions, simultaneous research, draft recovery when enabled and each player's final view after restart. These scenarios use standard projects to finish the game.

The same command also tests buying and discarding a private Prelude through Board of Directors. An isolated Worker advances a simulated clock through 36 days. It checks sign-in expiration mid-payment, automatic restoration of a previous notification opt-in after signing back in, interrupted ocean placements, the other player's Arctic Algae rewards and a Focused Organization exchange. The same suite checks both Applied Science conversions, Main Belt Asteroids and all three World Government Advisor choices. It verifies that Terraforming Deal rewards ordinary terraforming immediately after the government action. The notification provider is a local fake. No Apple or Cloudflare account is required.

The full-game test uses the mobile decision code against the real engine with a limited opening pool and standard projects through scoring. It restarts the engine after one player buys a project during setup and again during later research. It compares the buyer's cards and credits and the other player's outstanding choices before and after each restart. The engine tests in `tests/ResearchRecovery.spec.ts` also cover draft picks, pending payments and older saves. Exhaustive card interactions, concurrent games, extended storage and physical-device delivery remain unverified.

## Game scope and local Node server limitations

- Tharsis, Corporate Era, both Prelude sets, two to five players, with Stack Ranking, Regular draft or No draft. Fast mode is an option when creating a game: after the first action of a turn, a player takes a second action or passes for the generation. The engine applies it through `fastModeOption`. Saved games keep their draft mode, Fast mode and computer strategy. New Hard seats use strategy version 3. No other expansions. The client draws 287 cards from the engine data, with a text summary of each. Check complex cards against the source before claiming exact parity. Unsupported prompts display a notice.
- Username and password are the chosen sign-in method. Passwords are hashed with scrypt and per-account salts. Sessions expire after 30 days. Recovery, deletion, handling unavailable invitees, abuse controls, hosting and backups are pending. Keep the raw engine isolated because its original seat links grant control of players.
- The iOS client and gateway use direct Apple Push Notification service (APNs). The local launcher always disables delivery. Tests use simulated connections. Actual delivery, receipt on the lock screen and notification routing on a physical phone are unverified. The server polls every 30 seconds and verifies a decision is still pending before sending. The account database and game saves are separate, so a crash during delivery could result in a duplicate alert.
- The engine records pending research offers, selected cards awaiting payment and completed purchases. The input route waits for research and draft saves and reports an error if a save rejects. The underlying database can still suppress write errors. Before hosting, test disk failures and restoring accounts and games together. Protect active games from the default purge if using PostgreSQL.
- The Node server is a local prototype. The hosted beta runs on Cloudflare Workers. Keep upstream attribution and licensing. Verify applicable rights for names, card content and other assets before distribution.

## Card design system

On Turn, tap the back arrow to revise the current step. When there are no earlier steps, the arrow returns to My games. Tap Games to leave mid-step and keep your choices for the same decision in this session.

The five tabs are Turn, Mars, Cards, Players and History. Tap a tab to open it, and tap the open tab to go to the top of its page. A dot marks Turn for as long as the game waits for you. In the phone app, swipe left or right across the page to move one tab at a time, or slide a finger along the bottom bar and release on any tab. Swiping on the Hand and Board switch changes only that pair. Tap a space on the map to inspect it on Mars or select it during placement. Tap Zoom to pan across the board and Fit to see the full width. With a screen reader on, use the tabs directly.

The Cards tab keeps Hand and Board separate. Hand lists your corporation and Preludes under Starting cards until they are played. Tap a printed tag to filter Hand or Board. Each remembers its search, filters, sort order and scroll position. The keyboard’s Search key keeps the filter. The × clears the text for another search. Done returns to the list without the search. Board groups the corporation and Preludes above played projects by default. Each visible group normally uses three columns, or two for groups of two or four cards. Narrow spaces and larger text can reduce the column count.

Tap Players to open Overview for all players. Choose a rival to open their board. You can also tap the resource row at the top of the screen, then a rival’s row in the table. Back returns you to the tab you came from. Your resources stay pinned. The rival’s TR, tags and resources appear on their board. The corporation and Preludes start expanded above played projects. Each board remembers its own scroll position and whether you collapsed that section. Choose All to compare scores, resources and tags. The Resources view shows each amount followed by its production. Choose Stock or Production, then tap a resource to sort by it.

When Hand is sorted By type, Play project card opens in the same order if it offers the full hand. Choose Offer order to see the original sequence. Tap a card in a picker to select it or undo the selection. The raised check marks a selection. Tap the bottom strip of a card or its magnifier to read the rules without changing your choice. Blocked cards still open for inspection. Confirm the move separately.

In Stack Ranking, rank every card in a pack and lock it to continue. You can rank the next pack without waiting for other players. Purchases wait until the draft resolves. Use an updated client for Stack Ranking.

During a signed-in session, returning to the same draft decision restores the unsubmitted pick or partial ranking. The app checks the seat, table, generation, request and offered cards before restoring a ranking. Signing out clears saved picks.

History shows the newest actions and effects first. It opens on the new generation after one starts, but a log you are reading stays in place until you leave the tab. Each entry leads with the player and time, then totals the action’s costs and gains. Resources added to or removed from a card appear as a signed amount and icon with a link to the card. Every tile gets its own line with its placement bonus, followed by a line for each other player the action affected. Selecting a location in History jumps to that tile. During placement, selecting a visible tile keeps the map still. On Mars, expand a claimed milestone or funded award to see the scores at that point in the game. Awards also show current standings. Older games may lack the earlier scores.

`src/CardFace.tsx` draws the cost, requirements, tags, effects, production and points from the engine data. Played projects keep their printed production changes and one-time gains alongside stored resources and action status. A red outline means any player. The brown box shows production, with losses above gains. The caption from `src/effects.ts` is part of the spoken label. `src/design.ts` defines the colors, sizes and spacing. Prototype sets names and numbers. Its author marked it free for personal use, so replace it or get permission before any public release. Captions and rules use the system font.

Use `NamedPlayer` from `src/NamedPlayer.tsx` wherever History, Recap or tile details name a player, including the target of a theft or removal. It puts the player's color beside their name. Use `PlayerInText` from the same file inside a sentence and `PlayerDot` for the marker alone. Do not print a player's name as plain text or draw another dot. In log lines, `activityEntry` in `server/log.mjs` marks each player named after the start of the line with a `player` color, and the app marks those with `PlayerInText`. New log messages need no extra work if they pass the player with `b.player(...)`.

After changing the deck, rebuild the engine and run `npm run cards` in `mobile/`. Review the generated faces and update the captions. Run `node scripts/board-art.cjs` to refresh the bundled game icons, font and backdrop from the repository assets. Run `npm test` and `npm run test:cards`, then follow the [resource icon checklist](tests/native/README.md#resource-icon-review).

## Apple notification configuration for the Node backend

No credentials are included. The direct provider is in server/apns.mjs. The Expo notifications library supplies the native iOS token, permissions and tap listener. The gateway sends the request over HTTP/2 directly to Apple. Each signed-in installation opts in independently. Users may choose one reminder after 12, 24 or 48 hours or turn it off. The interval starts when Apple accepts the initial alert for that device. Acceptance does not confirm delivery to the phone. Older records without an acceptance time use the time the turn began. Quiet hours defer sends from 10 pm until 8 am in the selected time zone. A table can be muted. The payload contains a generic message and a table reference. The client checks membership before opening the game.

A device build needs an approved identifier and matching push entitlement, a reachable HTTPS endpoint in EXPO_PUBLIC_TABLE_URL and the matching development or production environment. If a distribution profile omits its environment, set EXPO_PUBLIC_APNS_ENVIRONMENT at build time. The gateway entry point in server/index.mjs keeps APNs off unless MARS_ENABLE_APNS equals yes. It requires MARS_APNS_ENVIRONMENT, MARS_APNS_BUNDLE_ID, MARS_APNS_TEAM_ID, MARS_APNS_KEY_ID and MARS_APNS_KEY_PATH pointing to a protected external Apple signing key. Keep all key material outside the workspace and the client bundle. Obtain the device owner's explicit permission before each physical iPhone test.
