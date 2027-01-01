import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {maintainers,validatedMain} from './ota.mjs';
import {route as workerRoute} from './release.mjs';
import {github, origin, request, readExport, check, isCommit, route} from '../../mobile/scripts/ios-release.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const originalBase = '8fdc08b9aa7ed35c6d0d6c73a2eea3aaace71a95';
const signedRuntimes = new Set(['terraformars-ios-8', 'terraformars-ios-9', 'terraformars-ios-10', 'terraformars-ios-11']);
const git = (...args) => execFileSync('git', args, {encoding:'utf8',maxBuffer:32000000});
const summary = s => appendFileSync(process.env.GITHUB_STEP_SUMMARY, s+'\n\n');
const output = (k,v) => appendFileSync(process.env.GITHUB_OUTPUT,k+'='+v+'\n');
const get = async path => (await request(github+path,{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,
  Accept:'application/vnd.github+json'}})).json();

function changed(from, to) {
  check(isCommit(from) && isCommit(to), 'Invalid revision');
  git('merge-base','--is-ancestor',from,to);
  return git('diff','--no-renames','--name-only','-z',from,to).split('\0').filter(Boolean);
}

export function identity() {
  const native = ['app.config.js','app.json','icon.png','index.ts','package-lock.json','package.json','tsconfig.json'];
  const tree = git('-C','mobile','ls-tree','HEAD','--',...native).trim();
  check(tree.split('\n').length===native.length, 'Missing iOS source');
  const build = JSON.parse(readFileSync('mobile/app.json')).expo.ios.buildNumber;
  return {build, runtimeVersion:'terraformars-ios-'+build, fingerprint:sha(tree)};
}

// The native baseline is fixed by the owner in the private signer. It does
// not advance when a UI package is published or rolled back.
export function nativeBase(plan) {
  if (plan.runtime === 'terraformars-ios-7') return originalBase;
  check(signedRuntimes.has(plan.runtime) && isCommit(plan.nativeBase), 'Unknown native baseline');
  return plan.nativeBase;
}

export function decide(step, plan, info, baseline, delta, pending) {
  const runtime = plan.runtime;
  const source = nativeBase(plan);
  check(['auto','publish','check','rollback'].includes(step) &&
    Number.isSafeInteger(plan.revision) && plan.revision>=0 && isCommit(plan.active) &&
    hash(plan.fingerprint) && /^gh-[a-f0-9]{40}$/.test(plan.server), 'Invalid update plan');
  if (step==='rollback') {
    check(hash(plan.previous), 'No previous Friends package to restore');
    return 'rollback';
  }
  const record={revision:source, fingerprint:plan.fingerprint, runtimeVersion:runtime, build:runtime.split('-').at(-1)};
  const original = route(record,info,baseline,{friends:true});
  const unpublished = route(record,info,delta,{friends:true});
  if (original==='native' || unpublished==='native') return 'native';
  if (workerRoute(pending)!=='skip') return 'server';
  if (step==='auto' && plan.paused) return 'paused';
  if (step!=='check' && unpublished==='skip') return 'skip';
  return 'build';
}

// A 4-byte big-endian length precedes each frame. The first frame binds the commit,
// native identity and every asset hash. File bytes follow in manifest order.
export function pack(dir, info) {
  writeFileSync(join(dir,'candidate.json'), JSON.stringify(info),{flag:'wx'});
  const {digest,files,payload}=readExport(dir);
  const parts=[];
  const frame = bytes => {
    const length=Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    parts.push(length,bytes);
  };
  const raw=Buffer.from(JSON.stringify({info,payload}));
  check(sha(raw)===digest && raw.length<=250000,'Unexpected candidate metadata');
  frame(raw);
  for (const item of [payload.launchAsset,...payload.assets]) frame(files.get(item.url.split('/').at(-1)));
  const body=Buffer.concat(parts);
  check(body.length<=16*1024*1024,'Package exceeds 16 MiB. Review for TestFlight.');
  return {body,digest};
}

// Only a merged PR for this exact SHA can authorize an automatic release.
// The PR list omits merged_by, so confirm the full PR separately.
// A valid merge by anyone outside the environment's reviewers is not trusted.
export async function trustedMerge(head, proof, trigger, read) {
  const run=trigger.workflow_run;
  const repo=1504671740;
  check(isCommit(head) && run?.workflow_id===464355607 && run.event==='push' &&
    run.head_branch==='main' && run.head_sha===head && run.conclusion==='success' &&
    run.repository?.id===repo && run.head_repository?.id===repo && run.run_attempt===1 &&
    Number.isSafeInteger(run.id) && run.id>0 && proof===run.id+'-1', 'Expected the validated main push');
  const matches=(await read('/commits/'+head+'/pulls')).filter(pr=>
    pr.merge_commit_sha===head && pr.merged_at && pr.base?.ref==='main' && pr.base.repo?.id===repo);
  check(matches.length===1 && Number.isSafeInteger(matches[0].number) && matches[0].number>0,
    'No unique merged PR for this commit. Automatic publishing stopped.');
  const pr=await read('/pulls/'+matches[0].number);
  const user=pr.merged_by;
  check(pr.number===matches[0].number && pr.merged===true && pr.merge_commit_sha===head &&
    pr.base?.ref==='main' && pr.base.repo?.id===repo && user && Number.isSafeInteger(user.id) &&
    run.actor?.id===user.id && run.actor.login===user.login, 'The merged PR does not match this push');
  const people=maintainers(await read('/environments/terraformars-ota'));
  return {number:pr.number,merger:user.login,trusted:people.has(user.id) && people.get(user.id)===user.login};
}

async function plan() {
  const {GITHUB_SHA:head,STEP:step,RUNNER_TEMP:tmp}=process.env;
  check(git('rev-parse','HEAD').trim()===head,'Checkout changed');
  const proof=await validatedMain(head,get);
  const info=identity();
  const runtime = info.runtimeVersion;
  if (runtime !== 'terraformars-ios-7' && !signedRuntimes.has(runtime)) {
    return summary('Use TestFlight. This runtime has no approved Friends policy.');
  }
  if (step==='auto') {
    const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
    const pr=await trustedMerge(head,proof,event,get);
    if (!pr.trusted) {
      return summary('Not published. PR #'+pr.number+' was merged by '+pr.merger+', who is not a release maintainer. '+
        'Its client changes wait for the next eligible maintainer merge or a manual publish.');
    }
    summary('Verified PR #'+pr.number+' merged by '+pr.merger+' on protected main.');
  }
  const live=await (await request(origin+'/ios/releases', {
    headers:{'X-Terraformars-Runtime':runtime},
  })).json();
  check(live.runtime===runtime, 'Wrong signer runtime');
  const baseline=changed(nativeBase(live),head);
  const server=live.server?.slice(3);
  const mode=decide(step,live,info,baseline,changed(live.active,head),changed(server,head));
  const messages={
    native:'Use TestFlight. Check native inputs, update delivery, unsupported files and mobile/testflight.txt.',
    server:'Worker changes remain pending. After deployment run Publish manually from current main.',
    paused:'Automatic releases are paused after rollback. Use Publish manually after reviewing the fix.',
    skip:'There are no unpublished compatible client changes.',
  };
  summary('## Friends · Build '+info.build+' · '+step);
  summary('Validated main '+head+' (run and attempt '+proof+'). Live Worker '+live.server+'.');
  if(messages[mode])return summary(messages[mode]);
  summary('Review the [changes since the active package](https://github.com/dennis-ling-yt/terraforming-mars/compare/'+live.active+'...'+head+').');
  if(mode==='rollback') {
    summary('Restore the previous approved package as a newer signed revision. Automatic releases will pause.');
    return propose('rollback',live,live.previous);
  }
  check(/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(live.certificate),'Invalid public certificate fingerprint');
  writeFileSync(join(tmp,'plan.json'),JSON.stringify({live,info:{commit:head,...info,certificate:live.certificate}}),{flag:'wx'});
  output('build','yes');
}

function propose(action,live,digest) {
  check(hash(digest),'Invalid package');
  const audience=['terraformars','terraformars-ota',action,live.runtime,live.revision,digest,live.server.slice(3)].join(':');
  summary('**'+action+'** · revision '+live.revision+' → '+(live.revision+1)+' · SHA-256 `'+digest+'`');
  summary(process.env.STEP==='auto'
    ? 'This eligible merge will publish automatically to signed-in players on '+live.runtime+'.'
    : 'Confirm the operation and digest before approving this manual release.');
  output('audience',audience);
}

function bundle() {
  const tmp=process.env.RUNNER_TEMP;
  const {live,info}=JSON.parse(readFileSync(join(tmp,'plan.json')));
  const {body,digest}=pack(join(tmp,'ios'),info);
  summary('Built '+body.length+' bytes for '+live.runtime+'.');
  if(process.env.STEP==='check')return summary('Read-only rehearsal passed. No publish job or device update.');
  writeFileSync(join(tmp,'friends.bin'),body,{flag:'wx'});
  output('filehash',sha(body));
  propose('promote',live,digest);
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]==='plan')await plan();
  else if(process.argv[2]==='bundle')bundle();
  else throw Error('Unknown step');
}
