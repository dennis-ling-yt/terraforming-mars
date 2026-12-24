// The link fragment stays out of HTTP URLs. Link previews cannot consume a reset.
export function resetPage(method) {
  const nonce = crypto.randomUUID();
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
  return new Response(method === 'HEAD' ? null : `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reset password · Terraformars</title>
<style nonce="${nonce}">
:root{color-scheme:dark;--bg:#091321;--panel:#122238;--field:#0a172a;--edge:#456078;--text:#f4f7fc;--soft:#bdcbdd;--accent:#85e7cd;--danger:#ffafa2}
@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f1f4f8;--panel:white;--field:#f7f9fc;--edge:#97a7b9;--text:#10233d;--soft:#475f77;--accent:#096e60;--danger:#ad321c}}
*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px 16px;background:var(--bg);
 color:var(--text);font:1rem/1.5 system-ui,-apple-system,sans-serif}
main{width:min(100%,26rem);min-width:0}
header{display:flex;align-items:center;gap:10px;margin:0 0 20px 4px;font-size:1.25rem;font-weight:750;letter-spacing:-.03em}
section{padding:clamp(20px,6vw,32px);background:var(--panel);border-radius:22px;box-shadow:0 12px 50px #030b1812}
h1{font-size:1.57rem;line-height:1.2;margin:0;letter-spacing:-.035em}
p{margin:10px 0 0;color:var(--soft);overflow-wrap:anywhere}
label{display:block;margin:18px 0 6px;font-weight:600}
input[type=password],input[type=text],button{width:100%;min-height:50px;font:inherit;background:var(--field);color:var(--text);padding:10px 12px;border:1px solid var(--edge);border-radius:12px}
button{background:var(--accent);color:var(--bg);border:none;font-weight:700;cursor:pointer;margin-top:20px}
button:disabled{opacity:.65} :focus-visible{outline:3px solid var(--accent);outline-offset:3px}
#notice{color:var(--danger)} #notice:empty{display:none}
#hint,footer{color:var(--soft);font-size:.89rem;margin:6px 0 0}
#show{width:20px;height:20px;accent-color:var(--accent);margin:0}
label[for=show]{display:flex;align-items:center;gap:10px;font-size:.93rem;min-height:44px;margin:8px 0 0;font-weight:500}
footer{margin:16px 5px 0;text-wrap:balance}
</style></head>
<body><main>
<header><svg aria-hidden="true" width="44" height="44" viewBox="0 0 48 48">
<defs><linearGradient id="red" x2="0.35" y2="1"><stop stop-color="#ffbc65"/><stop offset="1" stop-color="#c53931"/></linearGradient></defs>
<circle cx="24" cy="24" r="18" fill="url(#red)"/><path fill="#99282b" opacity=".48" d="M6 24l10-5 6 2 9-8 7 3-7 9-8 2-7 6zM18 40l14-10 9-2q-5 16-23 12"/>
<path d="M7 27Q-7 43 25 29T41 16" stroke="#f8cd76" fill="none" stroke-width="3" stroke-linecap="round"/></svg>Terraformars</header>
<section><h1 id="title">Reset password</h1><p id="status" role="status">Checking your link…</p>
<noscript>Open this link in a browser with JavaScript enabled.</noscript>
<form hidden id="reset" method="post">
<input hidden id="account" autocomplete="username" readonly>
<label for="password">New password</label>
<input id="password" type="password" autocomplete="new-password" required minlength="12" maxlength="128" aria-describedby="hint">
<p id="hint">Use 12–128 characters.</p>
<label for="again">Confirm password</label>
<input id="again" type="password" autocomplete="new-password" required maxlength="128">
<label for="show"><input type="checkbox" id="show">Show passwords</label>
<p role="alert" id="notice"></p><button>Save password</button>
</form><button id="retry" hidden>Check again</button>
</section><footer id="foot">Only use a link your host sent you privately.</footer>
</main><script nonce="${nonce}">
'use strict';
const el = id => document.getElementById(id);
const form = el('reset'), submit = form.querySelector('button');
const password = el('password'), again = el('again');
let code = location.hash.slice(1);
history.replaceState(null, '', '/reset');
// Opening another reset link in this tab may only change the fragment.
// Start with a clean form and check the new link with the server.
window.addEventListener('hashchange', () => { if (location.hash) location.reload(); });
function finish(title, message) {
  code = '';
  form.reset();
  form.hidden = true;
  el('retry').hidden = true;
  el('title').textContent = title;
  el('status').textContent = message;
  el('foot').hidden = true;
}
async function post(action, data) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch('/reset/' + action, {
      method:'POST', headers:{'Content-Type':'application/json'}, credentials:'omit', redirect:'error',
      body:JSON.stringify({code, ...data}), signal:controller.signal
    });
    const result = await response.json();
    if (response.status === 410) {
      finish('Link no longer valid', 'If you already saved your password, sign in with it. Otherwise, ask your host for a new link.');
      return;
    }
    if (!response.ok) throw new Error(response.status === 429 ? 'Wait a minute and try again.' :
      response.status === 400 ? 'Use 12–128 characters.' : 'Recovery is unavailable. Try again later.');
    return result;
  } finally { clearTimeout(timer); }
}
async function load() {
  if (!/^[a-f0-9]{64}$/.test(code)) return finish('Open the full link', 'Return to the message from your host and tap the original reset link.');
  el('retry').hidden = true;
  try {
    const info = await post('details', {});
    if (!info) return;
    el('account').value = info.name;
    el('status').textContent = 'Choose a new password for @' + info.name + '. Your games will stay in place.';
    el('foot').textContent = 'This link works once and expires ' + new Date(info.expires).toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'}) + '.';
    form.hidden = false;
  } catch (e) {
    el('status').textContent = e.constructor === Error ? e.message : 'Could not check this link. Check your connection.';
    el('retry').hidden = false;
  }
}
el('retry').onclick = load;
el('show').onchange = () => {
  password.type = again.type = el('show').checked ? 'text' : 'password';
};
form.onsubmit = async event => {
  event.preventDefault();
  if (submit.disabled) return;
  el('notice').textContent = '';
  if (password.value !== again.value) {
    el('notice').textContent = 'Passwords don’t match. Enter the same password twice.';
    again.focus();
    return;
  }
  submit.disabled = password.disabled = again.disabled = true;
  submit.textContent = 'Saving…';
  try {
    if (await post('save', {password: password.value})) {
      finish('Password changed', 'Open Terraformars and sign in as @' + el('account').value + ' with your new password. You’re signed out on every device.');
    }
  } catch (e) {
    el('notice').textContent = e.constructor === Error ? e.message : 'Could not confirm the change. Try signing in with the new password before retrying.';
  } finally {
    submit.disabled = password.disabled = again.disabled = false;
    submit.textContent = 'Save password';
  }
};
load();
</script></body></html>`, {headers});
}
