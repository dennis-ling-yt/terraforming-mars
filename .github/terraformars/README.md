# Terraformars releases

Open a pull request into main and wait for **Terraformars validation**. It compiles the engine, exercises the mobile and Worker suites, exports an unsigned iOS JavaScript bundle and rehearses Wrangler. No OTA update, Apple upload or device test runs here.

After a merge, open **Actions → Terraformars → Check pending Worker changes**. The workflow compares main to the last live release, so an earlier failed or held server change stays in the comparison. Client-only changes ordinarily require no Worker deployment.

* A compatible Worker change publishes the tested artifact to mars-table-beta. The health response must report gh- followed by the full commit SHA. An in-progress deployment is allowed to finish. A newer main or changed live baseline prevents an outdated job from publishing.
* Changes to the rules, saved games, shared contracts, access controls and deployment configuration can require owner review. See release.mjs for the exact path list. Classification by path cannot prove compatibility. Verify old clients and saved games before merging. If a deployment is held, review the linked diff and confirm compatibility, then use **Actions → Terraformars → Run workflow** on main as dennis-ling-yt. Enter the exact reviewed 40-character commit in reviewed_sha. A mismatch cannot publish.
* With reviewed_sha blank the owner can rehearse the checks and read the existing Worker version list without deploying. Keep CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the main-only cloudflare-beta environment. Keep Apple, OTA and signup keys out of Actions.
* The last manually deployed release beta-10 uses the source snapshot at automation setup as the comparison floor. Setup itself publishes nothing. The first eligible deployment includes earlier merged server work as well. If the live marker is unknown, reconcile it before enabling another deployment. Do not replace the Directory or Table bindings.
* If post-deploy verification fails, check Cloudflare deployments and the public health response first. A code rollback cannot undo saved data changes. Check the running revision and storage compatibility before any rollback.

Anyone trusted to merge can change release code. Review workflow and dependency changes carefully. Restrict both repository write access and the deployment token to the minimum needed.

## Private iPhone delivery

The publisher runs separately on the trusted Mac. Follow [the beta checklist](../../mobile/cloudflare/BETA.md) before enabling it. This workflow never signs an iPhone update.

1. Before dispatch, confirm that the plan supports the configured 2,000 ms Worker CPU limit with zero additional cost. If uncertain leave delivery off. Review the entire Worker when replacing beta-10. Its comparison floor predates automation and omits earlier pending code.
2. In the existing Cloudflare account create a dedicated private KV namespace named `terraformars-ios-updates`. Put just its ID in the fork’s **Settings → Environments → cloudflare-beta** as environment secret `MARS_KV_NAMESPACE`. Keep the KV token off GitHub.
3. On **mars-table-beta** set Worker secret `MARS_UPDATE_USERS` to the verified existing pilot username in lowercase. Keep names out of Actions.
4. As the owner, run **Terraformars** on main with the full reviewed SHA in `reviewed_sha` and check `bind_updates`. This allows adding a missing binding even when the Worker code is current. The workflow checks the active bindings and adds `MARS_UPDATES` to the deploy config. Leave the box unchecked on later deployments. A missing namespace ID, changed binding or missing membership secret stops deployment when updates are active.
5. Confirm the active version, binding and pilot access after deployment. Only after the phone trial succeeds, update the Worker secret to comma-separated verified lowercase names with no spaces. To suspend downloads set the secret to `!`, which cannot match a username. Do not delete the namespace or rotate its ID during a deployment.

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
A future signer must independently verify trusted workflow identity and package bytes before using a signing key.
