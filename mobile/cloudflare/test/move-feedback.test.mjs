import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {emptyPayment} from '../../src/game.ts';
import {moveFeedback} from '../../src/moveFeedback.ts';
import {projectStep, projectTable} from '../../tests/native/projects.mjs';
import {group} from './qa-group.mjs';

async function table(t) {
  const {api} = await group(t, ['sol', 'luna']);
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  const read = () => Promise.all([0, 1].map(i => api(i, 'view', {id})));
  async function submit(views, seat, action) {
    const before = views[seat];
    const command = {id, requestId: before.requestId, action};
    const after = await api(seat, 'move', command);
    return {after, result: moveFeedback(before, after, before.thisPlayer.name, command)};
  }
  for (let i = 0; i < 6; i++) {
    const views = await read();
    const {seat, response} = projectStep(views, i);
    const {after, result} = await submit(views, seat, response);
    assert.equal(after.marker, i === 5 ? '6:2:v2' : (i + 1) + ':2');
    if (i < 2) assert.equal(result, undefined);
    if (i === 2) assert.equal(result.resources.steel.stock, 8);
    if (i === 5) {
      assert.equal(views[seat].game.phase, 'preludes');
      assert.equal(after.game.phase, 'action');
      assert.equal(result, undefined);
    }
  }
  return {id, api, read, submit};
}

test('the real table isolates Prelude, staged payment and nested project results', async t => {
  const {id, api, read, submit} = await table(t);
  const views = await read();
  const {response} = projectStep(views, 6);
  const {prompt} = await api(0, 'preview', {id, requestId: views[0].requestId, actions: [response]});
  const index = prompt.options.findIndex(item => item.loss?.target === views[1].color);
  const target = {type: 'or', index, response: {type: 'option'}};
  const staged = await submit(views, 0, {type: 'staged', actions: [response, target]});
  assert.equal(staged.after.marker, '8:2:v2');
  assert.equal(staged.result.resources.megacredits.stock, -9);
  const next = await read();
  const nested = await submit(next, 0, projectStep(next, 8).response);
  assert.equal(nested.after.marker, '9:2:v2');
  assert.equal(nested.result.resources.titanium.production, 1);
});

test('a staged City links the new tile and the project added to Hand', async t => {
  const {read, submit} = await table(t);
  const views = await read();
  const index = views[0].waitingFor.options.findIndex(item => item.title === 'Standard projects');
  const response = {type: 'projectCard', card: 'City', payment: {...emptyPayment(), megacredits: 25}};
  const actions = [{type: 'or', index, response}, {type: 'space', spaceId: '14'}];
  const {after, result} = await submit(views, 0, {type: 'staged', actions});
  assert.equal(after.cardsInHand.length, views[0].cardsInHand.length + 1);
  const added = after.cardsInHand.filter(card => !views[0].cardsInHand.some(old => old.name === card.name));
  assert.equal(added.length, 1);
  assert.deepEqual(result, {
    resources: {megacredits: {stock: -25, production: 1}},
    hand: [added[0].name],
    placements: [{id: '14', event: '1:8:14'}],
  });
});

test('a completed computer turn without a status still suppresses feedback', async t => {
  // Give the second seat to the computer at the scripted handoff after Space Elevator.
  const dir = await mkdtemp(join(tmpdir(), 'mars-feedback-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const entry = join(dir, 'computer.mjs');
  const fixture = JSON.stringify(fileURLToPath(new URL('./qa-recovery-worker.mjs', import.meta.url)));
  await writeFile(entry, `
    import {Table as Game} from ${fixture};
    export {default, Directory} from ${fixture};
    export class Table extends Game {
      async progress(table, state, actor, move) {
        const before = table.players[0].responseTime?.responses;
        if (state.revision === 9) Object.assign(table.players[1], {computer: 'easy', strategyVersion: 1});
        const result = await super.progress(table, state, actor, move);
        if (state.revision === 9 && table.players[0].responseTime?.responses !== before + 1) {
          throw new Error('The Space Elevator confirmation must count once.');
        }
        return result;
      }
    }`);
  const {api} = await group(t, ['sol', 'luna'], entry);
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  const read = () => Promise.all([0, 1].map(i => api(i, 'view', {id})));
  for (let i = 0; i < 8; i++) {
    const views = await read();
    const {seat, response} = projectStep(views, i);
    await api(seat, 'move', {id, requestId: views[seat].requestId, action: response});
  }
  const views = await read();
  const before = views[0];
  const command = {id, requestId: before.requestId, action: projectStep(views, 8).response};
  const after = await api(0, 'move', command);
  assert.equal(before.game.phase, 'action');
  assert.equal(before.marker, '8:2:v2');
  assert.notEqual(command.action.type, 'staged');
  assert.equal(after.game.phase, 'action');
  assert.equal(after.players[1].computer, 'easy');
  assert.equal(after.computerStatus, undefined);
  assert.ok(Number(after.marker.split(':')[0]) > 9);
  assert.ok(after.waitingFor);
  assert.equal(after.thisPlayer.titaniumProduction, before.thisPlayer.titaniumProduction + 1);
  assert.equal(moveFeedback(before, after, 'sol', command), undefined);
});
