# Mars Alerts QA

This is a supervised test of the development build on one iPhone. The Mac
plays the other seat. It uses disposable accounts, a temporary local Worker,
and the existing Node APNs transport for Apple's sandbox. The phone uses
the app's regular Expo notification adapter and beta account flow.
Production delivery and the hosted Worker are outside this test.

## Before a run

- Run Mac rehearsals and unsigned local builds without separate approval.
  Separately confirm any Apple capability, provisioning, credential use or
  trust changes. Never install a certificate or change system trust as part
  of the build. Get fresh approval for each phone run, including the install,
  private Wi-Fi listener and the number of real notifications.
- From `mobile`, run
  `node --test tests/native/rehearse-device-alerts.mjs` with Node 26 and the
  local Worker dependencies installed. This uses loopback, test accounts and
  a simulated provider. It exercises both account recovery and opt-out.
  Do not proceed on a failure.
- The QA Mac needs a private hostname that resolves on the iPhone and an
  HTTPS certificate the phone trusts for that name. Confirm the approved
  network and addresses. Set `MARS_QA_MAC_IP`, `MARS_QA_PHONE_IP`,
  `MARS_QA_HOSTNAME`, `MARS_QA_TLS_CERT` and `MARS_QA_TLS_KEY` locally.
  The last two are file paths. The listener uses port 38837 and accepts
  requests only from the specified phone address. Use no public tunnel.
- Confirm the developer profile permits development notifications for
  `com.dennisling.marstable.qa`. The QA app replaces a previous **Mars QA**
  installation with this same ID. It does not replace **Terraformars**.
  Confirm the sandbox key covers this QA topic. Set `MARS_QA_TEAM_ID`,
  `MARS_QA_APNS_KEY_ID` and `MARS_QA_APNS_KEY_PATH` only as authorized.
  Keep private key files outside the project. The phone build needs only
  the hostname and, for signing, the team ID.
- Use `bash tests/native/build-device-alerts.sh --unsigned`
  for a local build check, or `--signed` with the approved profile. Neither
  mode installs or launches the app. Inspect the resulting app in
  `.local/phone-alerts/<mode>/Build/Products/Release-iphoneos` before use.
  Confirm the QA bundle ID, intended HTTPS endpoint and absence of the
  simulator notification module. For a signed app also verify the signature,
  team and development push entitlement. Stop on any mismatch.

## One approved lock-screen check

1. Start `node tests/native/device-alerts.mjs --approved-device` in an
   interactive Mac terminal. Install only the approved signed QA app.
   Use the private Wi-Fi network. Allow Local Network if prompted.
2. On the phone, create the disposable player **luna** using the local
   fixture word **test** and a unique throwaway password. Decline password
   saving. In Settings, turn on notifications, allow iOS permission if
   prompted, select 12 hours and enable quiet hours.
3. Accept **Orbital exchange**. Choose CrediCor, Biofuels, Terraforming Deal,
   Hired Raiders and Release of Inert Gases. Confirm the opening. The Mac
   command `status` must show revision 2 and enabled alerts.
4. Enter `expire` to move only the local service clocks forward 31 days.
   Confirm registration is inactive. Tap Refresh and sign back in as luna.
   Verify alerts return without another permission prompt or a toggle tap.
   Verify 12 hours and quiet hours survived a settings refresh. Check that
   Back returns to My games on the first tap.
5. Enter `night`, then `handoff`. The Mac plays its two Preludes. Expect
   revision 4, a pending decision and no ready alert. Enter `day` and
   expect a ready turn. Mute Orbital exchange in Settings. Check `status`
   for no ready or scheduled alert. Unmute and confirm the turn is ready.
6. Lock the phone. Only with approval for one real alert, enter `turn` once.
   Record Apple acceptance and the user's observation separately. The user
   should see one “Your turn” notification and tapping it should open the
   Biofuels and Terraforming Deal choice for Orbital exchange. Do not
   submit the choice if testing the reminder.
7. Only if a reminder was authorized, use `advance` once to advance by the
   selected interval. If it lands in quiet hours use `day`. Lock the phone,
   enter `reminder` once and confirm a single “Still your turn” alert.
   After acceptance, `status` should show no further scheduled reminder.
8. Enter `quit` even on failure. The terminal also closes the service on
   EOF or after 20 minutes. No automatic resends are armed. Stop after any
   uncertain delivery and ask before another attempt.

## Additional checks with separate permission

- Revoke notifications for Mars Alerts QA in iPhone Settings and foreground
  the app. Confirm registration clears. Re-enable the OS permission and
  return to the app. The switch must turn on again by itself. Verify both the
  switch and the local status.
- Sign out deliberately and create the second disposable player **terra**.
  Confirm no inherited game or alert opt-in. After signing back in as luna,
  confirm deliberate sign-out cleared the remembered opt-in.
- For a second recovery check, revoke iOS permission while the QA session
  is expired. Signing back in must leave alerts off without a prompt.

Keep results limited to the outcome, step and visible symptom. Do not save
raw notification payloads, request headers, device tokens or passwords.
