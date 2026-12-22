import {createHash, randomInt} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {inviteWord} from '../src/invite.ts';

const origin = 'https://mars-table-beta.dennislingyt.workers.dev';
const name = 'mars-table-beta';
const words = `
apple apron atlas baby badge bagel ball barn beach bean bear bell bench berry bike
bird boat book boot bread brick brush bunny cake camp candy canoe cape card
chair chalk charm chess chip clap clock cloud coast coral corn couch
dance dawn desk dime door drum duck dust earth farm fern field fish flame
floor foam fork frog fruit game gate glass globe gold grape grass green
hand happy heart hill home honey horse house jelly juice jump kite lake lamp
leaf lemon light lime lion lucky maple milk mint moon mouse music nest ocean olive
oven panda paper park peach pearl piano pine pizza plant pond pool puppy
queen radio rain river rock rose ruby salad sand seed sheep shell ship shirt skate
sleep smile snow sock soup spark spoon star stone storm sunny swing table
tiger toast train tree truck tulip water wave wind wolf wood world zebra
`.trim().split(/\s+/).filter(word => inviteWord(word) === word);

function issue(word) {
  if (process.env.CLOUDFLARE_AUTH_PROFILE !== 'mars-table' || !process.env.CI) throw Error('Profile');
  function wrangler(args, input) {
    const result = spawnSync('wrangler', args, {
      input, timeout: 120000, encoding: 'utf8', maxBuffer: 3000000, stdio: ['pipe','pipe','pipe'],
    });
    if (result.status !== 0) throw Error('Cloudflare command failed');
    return result.stdout;
  }
  const list = JSON.parse(wrangler(['deployments','list','--name',name,'--json']));
  if (!Array.isArray(list) || !list.length) throw Error('Missing deployment');
  const hash = createHash('sha256').update(word).digest('hex');
  wrangler(['secret','put','MARS_INVITE_HASH','--name',name], hash + '\n');
}

// Only the Mac dialog receives the word. Keep it out of shell history and logs.
function show(word) {
  const script = `
    ObjC.import('Foundation')
    const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
    const word = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding))
    const app = Application.currentApplication()
    app.includeStandardAdditions = true
    app.activate()
    app.displayDialog("Your invite word is " + word.toUpperCase() +
      "\\n\\nTell your friends this same word. Type it in Terraformars when creating an account. Uppercase and lowercase both work.",
      {withTitle: "Terraformars", buttons: ["Got it"], defaultButton: "Got it"})
  `;
  const result = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], {
    input: word, stdio: ['pipe', 'ignore', 'ignore'],
  });
  if (result.status !== 0) throw Error('Dialog');
}

export async function setInviteWord({publish = issue, request = fetch, pause = wait, display = show} = {}) {
  const options = {redirect: 'error'};
  const health = await request(origin + '/health', {...options, signal: AbortSignal.timeout(9000)});
  const service = await health.json();
  const release = /^beta-(\d+)$/.exec(service.release);
  if (!health.ok || service.service !== 'mars-table' || !release || Number(release[1]) < 4) throw Error('Health');

  // The gateway checks the invite before the password. A request with no
  // password can verify the active word but cannot create an account.
  async function active(invite) {
    const result = await request(origin + '/signup', {
      ...options, method: 'POST', headers: {'Content-Type':'application/json'},
      signal: AbortSignal.timeout(9000), body: JSON.stringify({name:'invite_check', invite}),
    });
    if (result.status === 403) return false;
    if (result.status !== 400 || !(await result.json()).message?.startsWith('Use a password')) throw Error('Validation');
    return true;
  }

  let word = words[randomInt(words.length)];
  if (await active(word)) {
    const alternatives = words.filter(other => other !== word);
    word = alternatives[randomInt(alternatives.length)];
  }
  publish(word);
  for (let i = 0; i < 10; i++) {
    await pause(5000);
    if (await active(word.toUpperCase()) && await active(word)) {
      console.log('Invite word active. Showing it in the Terraformars dialog.');
      display(word);
      return;
    }
  }
  throw Error('Activation');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await setInviteWord();
    console.log('Use this word for everyone until you decide to change it.');
  } catch (error) {
    const reason = ['Profile', 'Cloudflare command failed', 'Missing deployment', 'Dialog',
      'Health', 'Validation', 'Activation'].includes(error.message) ? error.message : 'Connection or configuration';
    console.error('Could not finish setting the word (' + reason + '). The previous invite may have changed.');
    process.exitCode = 1;
  }
}
