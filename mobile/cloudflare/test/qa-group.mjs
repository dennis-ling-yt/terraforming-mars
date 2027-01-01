import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {startPilot} from './stack.mjs';

// The first cards that every opening choice allows.
export const opening = ({waitingFor}) => ({type: 'initialCards', responses:
  waitingFor.options.map(o => ({type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name)}))});

export async function group(t, names = ['west', 'east', 'south'], entry = 'test/qa-recovery-worker.mjs', {pilot = false, nativeDeal} = {}) {
  const invite = 'north';
  const stack = await startPilot({entry, nativeDeal,
    inviteHash: pilot ? undefined : createHash('sha256').update(invite).digest('hex')});
  t.after(stack.close);
  const users = names.map(name => ({name, password: randomUUID()}));
  const tokens = [];
  async function post(seat, route, data, dropReply = false) {
    const headers = {'Content-Type': 'application/json', Authorization: 'Bearer ' + (tokens[seat] ?? '')};
    if (dropReply) headers['x-qa-lost-reply'] = 'yes';
    return fetch(stack.url + '/' + route, {method: 'POST', headers, body: JSON.stringify(data)});
  }
  async function api(seat, route, data = {}, expected = 200) {
    const response = await post(seat, route, data, expected === 504);
    const body = expected === 504 ? await response.text() : await response.json();
    assert.equal(response.status, expected, route + ' for seat ' + seat + ' returned ' + response.status +
      ' ' + (body.message ?? ''));
    return body;
  }

  for (const user of users) tokens.push((await api(null, 'signup', {...user, invite})).token);
  return {api, users, tokens, stack, post};
}
