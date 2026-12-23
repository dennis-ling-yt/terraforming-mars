import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validatedMain} from './ota.mjs';
import {check, github, origin, request} from '../../mobile/scripts/ios-release.mjs';

export function review(action, sha, plan, health) {
  const {main, revision, packageDigest} = plan;
  check(main === sha && health.service === 'mars-table' && health.release === 'gh-' + sha,
    'The pinned packages and deployed server must match main');
  check((revision === 0 || revision === 1) && /^[a-f0-9]{64}$/.test(packageDigest), 'No package pending');
  const next = revision === 0 ? 'pilot' : 'restore';
  check(action === next || action === 'check', 'Unexpected pilot step');
  return {next, audience: 'terraformars:terraformars-ota:pilot:terraformars-ios-7:' + revision + ':' + packageDigest};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const get = async path => (await request(github + path, {
    headers: {Authorization:'Bearer ' + env.GH_TOKEN, Accept:'application/vnd.github+json'},
  })).json();
  const run = await validatedMain(env.GITHUB_SHA, get);
  const plan = await (await request(origin + '/ios/plan')).json();
  const health = await (await request(origin + '/health')).json();
  const {next, audience} = review(env.STEP, env.GITHUB_SHA, plan, health);
  const effect = next === 'pilot' ? 'Change “My games” to “My games · OTA”.' : 'Restore the original “My games” heading.';
  appendFileSync(env.GITHUB_STEP_SUMMARY, [
    '## Build 7 · ' + env.STEP, '', 'Next signed update for the single pilot account only. ' + effect,
    'Source and live server ' + env.GITHUB_SHA, 'Validation ' + run, 'Package SHA-256 ' + plan.packageDigest,
    env.STEP === 'check' ? 'Read-only check. No approval or signing.' : 'Approve only after the phone owner is ready.',
  ].join('\n\n') + '\n');
  if (env.STEP === next) appendFileSync(env.GITHUB_OUTPUT, 'audience=' + audience + '\n');
}
