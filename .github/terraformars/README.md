# Terraformars releases

Open a pull request into main and wait for **Terraformars validation**. It compiles the engine, exercises the mobile and Worker suites, exports an unsigned iOS JavaScript bundle and rehearses Wrangler. No OTA update, Apple upload or device test runs here.

After a merge, open **Actions → Terraformars → Check pending Worker changes**. The workflow compares main to the last live release, so an earlier failed or held server change stays in the comparison. Client-only changes ordinarily require no Worker deployment.

* A compatible Worker change publishes the tested artifact to mars-table-beta. The health response must report gh- followed by the full commit SHA. An in-progress deployment is allowed to finish. A newer main or changed live baseline prevents an outdated job from publishing.
* Changes to the rules, saved games, shared contracts, access controls and deployment configuration can require owner review. See release.mjs for the exact path list. Classification by path cannot prove compatibility. Verify old clients and saved games before merging. If a deployment is held, review the linked diff and confirm compatibility, then use **Actions → Terraformars → Run workflow** on main as dennis-ling-yt. Enter the exact reviewed 40-character commit in reviewed_sha. A mismatch cannot publish.
* With reviewed_sha blank the owner can rehearse the checks and read the existing Worker version list without deploying. Keep CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the main-only cloudflare-beta environment. Keep Apple, OTA and signup keys out of Actions.
* The last manually deployed release beta-10 uses the source snapshot at automation setup as the comparison floor. Setup itself publishes nothing. The first eligible deployment includes earlier merged server work as well. If the live marker is unknown, reconcile it before enabling another deployment. Do not replace the Directory or Table bindings.
* If post-deploy verification fails, check Cloudflare deployments and the public health response first. A code rollback cannot undo saved data changes. Check the running revision and storage compatibility before any rollback.

Anyone trusted to merge can change release code. Review workflow and dependency changes carefully. Restrict both repository write access and the deployment token to the minimum needed.

## Friends iPhone updates

Use **Actions → Terraformars iOS updates** on main. This is the shared publisher for Build 7. Either **dennis-ling-yt** or **heyitaki** can approve, including the person who merged the change. Only one approval is needed. No local signing setup is needed.

1. Merge a reviewed PR and wait for **Terraformars** to succeed on main. The iOS workflow then compares the whole unpublished change with both the active package and the original build. It also checks for pending Worker changes.
2. Read the **Prepare Build 7** summary. Open the comparison and check every change since the active package. A green run may mean the workflow found nothing to offer, needs TestFlight, or is waiting for server work. If server work is pending, complete the normal Worker release first. Then run **publish** manually on main.
3. For an eligible correction, match the commit, action, revision and package digest in the summary with the pending approval. Choose **Review deployments → terraformars-ota → Approve and deploy** once. Reject anything unexpected. A merge alone cannot sign a package.
4. Confirm the publish job reports the next revision and matching digest. The app checks after sign-in, stages the package in the background and uses it on a later cold launch. Leave games running normally. A player who is offline or using an older build may still have older code.

### Manual operations

* **check** (default) runs the eligibility checks and, when eligible, exports a package without requesting approval or publishing. Confirm the summary says the rehearsal passed.
* **publish** prepares current main and requests approval if eligible. Start a fresh run if main changes, the server changes, the job fails or the seven-day artifact expires. Check the current revision at the game service's `/ios/releases` endpoint before retrying an interrupted request. A second attempt on the same run cannot publish.
* **rollback** requests separate approval to reissue the immediately preceding package with a new revision. The first rollback restores the original Build 7 package. Check server compatibility with the older client first. It leaves the Worker and saved games untouched. After rollback, automatic offers pause. Merge a fix and use **publish** to resume. There is no second rollback until another promotion succeeds.

### Scope and maintenance

Limit approvals to compatible corrections. The Build 7 filter allows top-level screen components under `mobile/src` except App.tsx, design.ts, boardArt.ts and selected PNG art. Review the actual behavior. Use TestFlight for new features, native or dependency changes, and anything outside that boundary. Register a new runtime and baseline with the signer before enabling a new build.

The unsigned artifact can be visible to repository readers. Only include public app assets and public client configuration. The approval job runs without a checkout. The private Worker independently checks GitHub identity, workflow bytes, reviewer, current main, package files, revision and server release. A change to the pinned workflow or tool hashes requires coordinated review and a signer update. Keep signing credentials outside GitHub.

Keep the private signer binding and existing MARS_UPDATES namespace. The owner uses bind_updates only for the initial namespace binding. MARS_UPDATE_USERS accepts verified lowercase names separated by commas, `*` for all signed-in Build 7 accounts or `!` to suspend downloads. The service cannot identify Apple's tester groups. Suspension cannot erase an installed package. Retain the baseline, active and previous files for recovery. Check storage growth before removing any older files.

## Shared approval rehearsal

After the Terraformars push run succeeds, choose **Actions → Terraformars OTA rehearsal → Run workflow** on main.
The summary shows the commit, validation run and attempt, target runtime and SHA-256 digest of the unsigned package description, which includes the file hashes.
Check the commit and compare the digest to the pending job name before choosing **Review deployments**.
Either dennis-ling-yt or heyitaki can approve, including the person who started the run.
An approval verifies one rehearsal. Start a new run if main changes, validation is repeated, or the rehearsal needs another attempt.

The runner discards the export. The workflow never signs, uploads a bundle, contacts the game service, or installs an app.
Pull requests run only the approval tests in this workflow. Existing Worker checks and deployment rules are separate.
The environment and user IDs are pinned to this fork. A recreated environment requires a reviewed configuration change.
The confirmation job checks GitHub review history and matches the candidate digest to the review job.
Use Terraformars iOS updates for an actual correction. This rehearsal cannot authorize a release.
