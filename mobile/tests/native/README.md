# Terraformars native regression suite

Run `npm run test:native` in `mobile` on an Apple silicon Mac with Xcode, the iOS 26.5 simulator runtime, CocoaPods and Node 26. Install the root, mobile and mobile/cloudflare dependencies first. If the generated Expo iOS project is absent or predates a native dependency change such as adding `expo-updates`, run `npx expo prebuild --platform ios --no-install` in mobile and `pod install` in mobile/ios.

The runner builds an isolated Release target with the bundle ID `com.dennisling.marstable.qa`. The Ruby generator reads the Expo project and writes a separate ignored workspace. Neither the UI tests nor the scenario endpoints are part of a normal app or Worker build.

The paired test uses two dedicated iPhone 15 Pro simulators with disposable accounts and an isolated workerd process on 127.0.0.1 port 38835. The runner creates and cleans up its own simulator pair. Set `IOS_RUNTIME` to a compatible installed CoreSimulator runtime identifier to select another iOS version. The test never selects a physical device. If Xcode reports a simulator Instruments connection failure and leaves a QA process stopped, the helper resumes only the suspended test runner or QA app in that simulator.

## Coverage

- Register both players with the secure keyboard, inspect settings, invite the second player, and accept through the lobby.
- Use Add by username and select No draft for the arranged deals. The local test service selects the deal independently of the generated game name. This keeps automatic naming and invitation recovery on the same path as in a normal game.
- Lose the first table creation acknowledgment. Use Retry original game and require exactly one table and the original creation request ID.
- Verify the opening cannot be confirmed without required selections. Inspect corporations, choose two Preludes, review the opening and relaunch the host from the saved session.
- Follow an arranged deal through Great Aquifer, ocean placements, standard projects, research, production and final scoring. The coordinator reads game state and describes taps. Only the client sends moves. The test compares each submitted response with the planned engine choice and checks final global parameters and visible scores.
- Test direct Apple notifications separately with an authorized physical device. No push keys, live accounts or network peers are needed by the simulator suite.

## Project cards and payments

Run `npm run test:native -- projects` for a separate two-player opening with
13 decisions. The host buys Asteroid, Space Elevator and Mine. The guest buys
Hired Raiders and Release of Inert Gases. Both players use real controls.
The test service checks the submitted payments against explicit expected
amounts and checks both players' resources at each handoff.

- Leave the table with a mixed Asteroid payment selected. Reopen the game,
  confirm the payment, then cold-launch the app before choosing the target.
- Try Space Elevator with insufficient funds, add and remove titanium, then
  combine steel, titanium, heat and M€. Check the selection after visiting the hand.
- Target the host with Hired Raiders, earn the Terraforming Deal bonus on two
  TR, then use Space Elevator's action to exchange one steel for 5 M€.

Run `npm run test:native -- returning` to play the same 13 decisions across a
simulated 31-day break. The recovery and alerts tests share this clock jump.
Both 30-day sessions expire after the Asteroid payment, before target selection.
The host relaunches the app and the guest pulls down on Mars to refresh when play reaches them.
Each must see the sign-in notice, sign back in with the original disposable
account, and reopen the table at the same decision. The suite checks the acting
player, move number, balances and each account's reminder interval. The
“Restored preferences” screenshots show the host's 12-hour reminder and the
guest's 24-hour reminder for visual review.
This scenario uses simulated alerts and does not contact Apple.

Run `npm run test:native -- alerts` to exercise beta notification recovery
across that same break. The host opts into turn alerts and turns quiet hours
off so local time cannot delay the test. The guest stays opted out. After
sign-in, both the Settings switches and the service must agree that only the
host is registered. When the guest finishes their second action, the runner
relaunches the host. The local provider must record exactly one “Your turn”
alert for that installation across two alarm calls. The simulated tap must
open the game against luna and its recap without a lobby selection or a refresh.

This scenario uses the QA bundle, iOS Keychain, the app's iOS adapter and the
local Worker. A Metro override replaces `expo-notifications` only for this run.
The stand-in reports existing iOS permission and maps requests for a reserved
`.invalid` address to loopback. The runner checks the bundled code before
launch. This covers app registration and routing with a simulated provider.
It cannot verify Apple's delivery, the iOS permission sheet or a real banner
tap. Each physical iPhone test still requires separate approval.

Run `npm run test:native -- compact` for the same project sequence on a third-generation iPhone SE host and iPhone 15 Pro guest. Both simulators use the largest standard Dynamic Type size. The test checks the accessible remaining balance, keeps the cash total on screen above the submit button and verifies that the button is reachable. It creates its own temporary simulators so existing simulator settings stay unchanged.

Run `npm test` in `mobile/cloudflare` for the same deal with five lost move
replies and Worker restarts. Another case submits competing payment choices
from two signed-in clients and checks that only one payment takes effect.
A separate test uses a simulated clock and a fake
Apple provider to verify notification recipients, table links, reminder timing
and cancellation. No external Apple service participates in either test.

## Visual regression checks

Run `npm run test:visual` with Python 3 and Pillow (tested with 12.3.0). Leave `MARS_QA_HOST` and `MARS_QA_GUEST` unset. The runner plays the project scenario on two temporary pairs. It checks six screenshots per pair, covering invitations, payments, attacks and returning turns. The standard pair uses iPhone 15 Pro simulators. The compact pair uses an iPhone SE host and iPhone 15 Pro guest with extra-extra-extra-large text. The reviewed references use iOS 26.5.

For a single profile, run `MARS_QA_VISUAL=1 npm run test:native -- projects` or substitute `compact`. A mismatch produces the actual screenshot and a pixel difference image in the run's `visual` directory. A missing image, unexpected device size, wrong test or a single changed RGB pixel below the iOS status bar fails the check.

To compare a saved successful run, use `python3 tests/native/visual.py projects /path/to/results`. Use `compact` for the larger text run. Inspect all six screenshots before intentionally regenerating a profile with `--record`. Check in changes to the references only when the rendered changes are intended.

### Resource icon review

Check the same six resource icons in the header, player boards, payments and
map bonuses. Cover the labels and identify each resource by its shape. Check
repeated bonuses at 10 points against the map legend. Ocean reserves use the
ocean tile. Placed oceans keep the white droplet.

On a player board, compare stock and production with the spoken labels.
Check that the coins below steel and titanium show their payment values.
Compare round tag icons with their names in card details, and check the
event count. On played cards, distinguish stored resources from the brown
production box and the points disc. Check that both card icons on
Experimental Forest carry a plant badge.

## Chained Prelude effects

Run `npm run test:native -- directors` to play 18 decisions on two simulators. Check the discard and purchase labels on a private Board of Directors draw, pay 9 M€ and 3 heat, then relaunch between the two Great Aquifer placements. The other player must receive both Arctic Algae rewards despite the relaunch. Verify that Focused Organization requires both the resource and the card before submitting the exchange.

The simulator sequence uses normal time. `npm run test:multiplayer` exercises the same deal across simulated days and Worker restarts, including actually discarding the Prelude in a separate game.

## Multiplayer scoring and recovery

`npm run test:multiplayer` also plays three-, four- and five-player games
through scoring with drafting on and off. These tests use the mobile decision
encoder and a local Worker without launching iOS.

In the three-player awards game, the Worker drops the replies to funding
Banker, Scientist and Thermalist, paying for Thermalist with 17 M€ and 3 heat,
and claiming Terraformer. Each time, the test restarts the Worker and retries
the move. It checks that the retry is rejected, the next decision survives,
and the player pays once. A final restart checks that all three players see
the same scores, including ties for first and second place.

## Single-phone UI checks

Local builds and simulator rehearsals can run without a separate approval.
Get approval for each physical iPhone run covering the scenario, QA installation, screen
control, captures, one cold reopen and the temporary Wi-Fi service. Use
disposable accounts only. No notification keys or hosted games are needed.
Each case starts with signup, reminder settings and retrying an invitation
after a lost reply. The Mac plays luna and checks the submitted moves.

| Scenario | What to inspect on the phone | Required partner output |
| --- | --- | --- |
| `opening` | Corporation details, selecting A2 and A4 on the map, bonus previews, blocked spaces, relaunch between oceans, and activity | `Verified opening, two oceans, handoff and activity.` |
| `projects` | Scroll ten projects, select from details and deselect, pay for Asteroid, press Home and return, reopen before targeting, check insufficient funds and read the recap | `Verified projectsComplete` |
| `recovery` | Lose the paid Asteroid reply, relaunch into a temporary outage, retry, sign back in after expiry and finish targeting without paying twice | `Verified recoveryComplete` |
| `directors` | Resolve Focused Organization, read the recap after the Mac plays Board of Directors, require both parts of the exchange, reopen before choosing a resource and check the five plants from Arctic Algae | `Verified directorsComplete` |
| `scoring` | Fund Landlord, reopen and check the next price, claim Terraformer, pass, decline any final greenery, and expand the winning score | `Verified scoringComplete` |

The recovery partner first drops an uncommitted payment and fails the
first refresh. Only Refresh game can restore the original payment draft.
On resubmission it closes the payment response socket after the Worker
commits the payment. For five seconds from the first lobby request it
returns HTTP 503, including any automatic foreground retries. The test
checks that sign-in stays hidden for six seconds before tapping Try again.
That retry must carry the same session and receive HTTP 401
from the Worker after 31 simulated days. Only then can the host sign in
again. The Worker checks the 12-hour preference and the next move checks
resource balances and temperature. This leaves the phone's network settings,
clock and other apps alone. No Apple notifications are sent.

The scoring fixture plays both seats locally up to the final action phase
before the phone opens the table. Sol starts at 20 TR and earns all 42
increases (9 oceans, 19 temperature steps and 14 oxygen steps). The test
expects 62 TR plus 14 greenery points and 5 points each for the award and
milestone, totaling 86 VP. Luna passes throughout and retains 20 VP.

### Rehearsal

The local partner forwards the signed-in client’s change feed for the lobby and its test game. The Worker can wait 18 seconds before replying, so the partner allows 23 seconds within the app’s 25-second timeout. If a move is disabled and the header says “Updates delayed,” verify that the partner is serving the change feed.


From `mobile`, use the ordinary Release simulator QA build for testing with
`EXPO_PUBLIC_TABLE_URL=http://127.0.0.1:38835` and beta mode off. Choose
one scenario from the table and use the same name in both commands. Start
`node tests/native/wifi.mjs --simulator <scenario>`, wait for the ready
message, then use
`python3 tests/native/opening.py --scenario <scenario> --simulator <simulator-id> <plan.xctestrun> <output.xcresult>`.
The simulator rehearses a partially filled username. Use a fresh partner
and result directory for each run. The helper watches the log and reopens
only the QA bundle after XCTest confirms termination. Running a test
directly in Xcode will time out waiting for this step.

### Physical run

For a physical run, generate the isolated workspace with
`MARS_QA_DEVICE_BUILD=1 ruby tests/native/project.rb`. Build the MarsDeviceQA
scheme for testing in Release with the QA development profiles, Node in production
mode, `EXPO_PUBLIC_MARS_QA=1`, `EXPO_PUBLIC_MARS_BETA=0`, and
`EXPO_PUBLIC_TABLE_URL=http://<Mac-local-hostname>.local:38836`. Verify the QA
bundle ID and local URL before installation. Do not use production accounts.

On trusted private Wi-Fi, set `MARS_QA_PHONE_IP` to the approved phone's
current private IPv4 address. Start `node tests/native/wifi.mjs --wifi <scenario>`.
Only the disposable host seat is exposed over HTTP on the Mac's private
en0 address, restricted to that client address. The guest and coordinator
stay on loopback. Launch the installed Mars QA app directly, then use the
same helper with `--approved-device <device-udid>` in place of
`--simulator <simulator-id>` and the MarsDeviceQA plan. Allow Local Network
if prompted. Stop the partner on success or failure. It also shuts down
automatically after 15 minutes. Get separate approval for any retry.

Require both a passing XCTest and the corresponding partner output. Review
the named screenshots and action timings in the local result bundle. Look
for clipping, obscured controls, delayed updates, and changes in position
after returning. Timings include XCTest overhead. Assess scrolling smoothness,
thumb reach and accidental taps separately by hand. Keep captures local.

## Physical notification recovery

The [device alert runbook](device-alerts.md) covers a separate development
build, the local rehearsal, and a supervised lock-screen check using Apple's
sandbox. Ask before each physical iPhone test, including retries.

## Investigating a failure

The runner prints the result directory under `mobile/.local/native`. Open Host.xcresult and Guest.xcresult in Xcode. The logs identify the seat, generation, decision number and prompt. Check the recording and the other seat's log before classifying a stalled request. The suite intentionally fails if a move does not advance the revision. A new run starts a fresh game.

Run `npm run test:cards` in mobile for the card fixtures, `npm test` in mobile and mobile/cloudflare for unit and Worker tests, and `npm run test:integration` in mobile for the original Node integration suite. Card fixtures compare specific paths with recorded game outcomes. They do not independently verify the rulebook or render every combination in the native app.
