import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {bundle} from '../build.mjs';

// Every name a game saved by Build 9, by the first Stack Ranking service, by 901eae36b or by a7f7f139e can hold.
// All four offered the same cards and goals.
import saved from './saved-cards.json' with {type: 'json'};

const require = createRequire(import.meta.url);
process.env.TSX_TSCONFIG_PATH = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url));
require('tsx/cjs');

test('the Worker without the unused expansions offers and restores every card the full rules do', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-cards-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'test/cards-entry.mjs');
  const worker = await import(join(dir, 'worker.mjs'));
  const full = {...require('../../../src/server/GameCards.ts'), ...require('../../../src/server/createCard.ts')};
  assert.ok(full.newCard('Dirigibles') && full.newCard('Splice'));
  assert.throws(() => worker.newCard('Dirigibles'));
  assert.throws(() => worker.newCard('Splice'));

  const {options} = worker.preset(['sol', 'luna'], false);
  const offered = ({GameCards}) => {
    const cards = new GameCards(options);
    return {project: cards.getProjectCards(), corporation: cards.getCorporationCards(),
      prelude: cards.getPreludeCards(), standard: cards.getStandardProjects()};
  };
  const [small, all] = [offered(worker), offered(full)];
  const names = cards => cards.map(card => card.name);
  const details = card => JSON.parse(JSON.stringify(card.properties));
  for (const kind of ['project', 'corporation', 'prelude', 'standard']) {
    // The order decides which cards a shuffled deck deals.
    assert.deepEqual(names(small[kind]), names(all[kind]));
    assert.deepEqual(names(small[kind]).sort(), saved[kind]);
    for (const [i, card] of small[kind].entries()) {
      assert.deepEqual(details(card), details(all[kind][i]), card.name);
      if (kind === 'standard') continue;

      // Loading a save looks a card up by name alone, in every expansion.
      assert.equal(worker.newCard(card.name).constructor, card.constructor, card.name);
      assert.equal(full.newCard(card.name).constructor, all[kind][i].constructor, card.name);
    }
  }
  const [{game}] = worker.inspect(worker.create(['sol', 'luna'])).views;
  assert.deepEqual(names(game.milestones), saved.milestones);
  assert.deepEqual(names(game.awards), saved.awards);
});
