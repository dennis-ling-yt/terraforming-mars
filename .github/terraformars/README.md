# Terraformars releases

Open a pull request into main and wait for **Terraformars validation**. It compiles the engine, exercises the mobile and Worker suites, exports an unsigned iOS JavaScript bundle and rehearses Wrangler. No OTA update, Apple upload or device test runs here.

After a merge, open **Actions → Terraformars → Check pending Worker changes**. The workflow compares main to the last live release, so an earlier failed or held server change stays in the comparison. Client-only changes ordinarily require no Worker deployment.

* A compatible Worker change publishes the tested artifact to mars-table-beta. The health response must report gh- followed by the full commit SHA. An in-progress deployment is allowed to finish. A newer main or changed live baseline prevents an outdated job from publishing.
* Changes to the rules, saved games, shared contracts, access controls and deployment configuration can require owner review. See release.mjs for the exact path list. Classification by path cannot prove compatibility. Verify old clients and saved games before merging. If a deployment is held, review the linked diff and confirm compatibility, then use **Actions → Terraformars → Run workflow** on main as dennis-ling-yt. Enter the exact reviewed 40-character commit in reviewed_sha. A mismatch cannot publish.
* With reviewed_sha blank the owner can rehearse the checks and read the existing Worker version list without deploying. Keep CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the main-only cloudflare-beta environment. Keep Apple, OTA and signup keys out of Actions.
* The last manually deployed release beta-10 uses the source snapshot at automation setup as the comparison floor. Setup itself publishes nothing. The first eligible deployment includes earlier merged server work as well. If the live marker is unknown, reconcile it before enabling another deployment. Do not replace the Directory or Table bindings.
* If post-deploy verification fails, check Cloudflare deployments and the public health response first. A code rollback cannot undo saved data changes. Check the running revision and storage compatibility before any rollback.

Anyone trusted to merge can change release code. Review workflow and dependency changes carefully. Restrict both repository write access and the deployment token to the minimum needed.
