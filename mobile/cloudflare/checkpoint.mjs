import {DEFAULT_GAME_OPTIONS} from '../../src/server/game/GameOptions.ts';
import {beginRanking, nextPack, rankPack} from './stack-ranking.mjs';
import {GameCards} from '../../src/server/GameCards.ts';
import {GameError, gameConfig} from '../src/game.ts';
import {choiceTitle} from '../server/turns.mjs';
import {message} from '../../src/server/logs/MessageBuilder.ts';

// The storage format and the meaning of an action evolve independently.
// Change the rules ID for incompatible gameplay, RNG or input changes. Keep
// the pilot's ID fixed so a new engine cannot silently adopt old tables.
const pilotRules = 'tharsis-55ccc3b25-mobile-1';
const rules = pilotRules;
const version = 2;

export function incompatible() {
  return new GameError(503, 'This game needs a compatible rules version. Your saved game is unchanged.');
}

// Compare JSON by value. Object property order is immaterial but the order of
// seats and options is significant to the protocol.
function canonical(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

export function preset(names, draft, showVP = 'yours', fastMode = false) {
  const {players, boards, initialDraft, seed, randomFirstPlayer, ...options} = gameConfig(names, draft, showVP, fastMode);
  return {players, options: {...options, boardName: boards[0], initialDraftVariant: initialDraft}};
}

// The upstream loader can warn and skip unrecognized cards. A missing card
// must not disappear permanently when the next player submits a move. Both
// draft settings use exactly the same decks. Cache only the immutable names.
let catalog;
function checkCards(saved) {
  if (!catalog) {
    const cards = new GameCards(saved.gameOptions);
    const names = list => new Set(list.map(card => card.name));
    catalog = {
      project: names(cards.getProjectCards()),
      corporation: names(cards.getCorporationCards()),
      prelude: names(cards.getPreludeCards()),
    };
  }
  function check(allowed, names) {
    if (!Array.isArray(names) || names.some(name => !allowed.has(name))) throw incompatible();
  }
  for (const [kind, allowed] of Object.entries(catalog)) {
    const deck = saved[kind + 'Deck'];
    check(allowed, deck.drawPile);
    check(allowed, deck.discardPile);
  }
  for (const p of saved.players) {
    for (const names of [p.dealtProjectCards, p.cardsInHand, p.draftedCards, p.draftHand]) check(catalog.project, names);
    if (p.pendingResearch) {
      check(catalog.project, p.pendingResearch.cards);
      if (p.pendingResearch.awaitingPayment) check(catalog.project, p.pendingResearch.awaitingPayment);
    }
    check(catalog.prelude, p.dealtPreludeCards);
    check(catalog.prelude, p.preludeCardsInHand);
    check(catalog.corporation, p.dealtCorporationCards);
    check(catalog.corporation, p.pendingInitialActions);
    if (p.pickedCorporationCard !== undefined) check(catalog.corporation, [p.pickedCorporationCard]);
    for (const card of p.playedCards) {
      if (!Object.values(catalog).some(names => names.has(card.name))) throw incompatible();
    }
  }
}

// Score visibility changes the returned player models, never gameplay or replay.
// The original pilot wrote version 1 with no rules ID or replay evidence.
// Reading it never writes a migration back to the Durable Object.
export function checkEnvelope(state) {
  if (!state || (state.version !== version && state.version !== 1)) throw incompatible();
  const legacy = state.version === 1;
  if (legacy) {
    if (rules !== pilotRules || 'rules' in state || 'resume' in state) throw incompatible();
  } else if (state.rules !== rules || !state.resume) throw incompatible();

  const {saved, tail, revision, requestIds, warnings} = state;
  if (!Array.isArray(saved?.players) || !Array.isArray(requestIds) || !Array.isArray(warnings) ||
      !Array.isArray(tail) || !Number.isSafeInteger(revision) || revision < tail.length ||
      requestIds.length !== saved.players.length || !Array.isArray(saved.gameLog) ||
      !requestIds.every(id => id === null || (typeof id === 'string' && id.length > 0))) throw incompatible();
  const pending = requestIds.filter(Boolean);
  if (new Set(pending).size !== pending.length) throw incompatible();
  const rng = saved.rng;
  if (rng?.kind !== 'sfc32' || !Array.isArray(rng.state) || rng.state.length !== 4 ||
      !rng.state.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff)) throw incompatible();
  const visibility = saved.gameOptions?.showVP;
  if (visibility !== 'yours' && (legacy || visibility !== 'all')) throw incompatible();
  const fastMode = saved.gameOptions.fastModeOption;
  if (typeof fastMode !== 'boolean' || (legacy && fastMode)) throw incompatible();
  const {options, players} = preset(saved.players.map(p => p.name), saved.gameOptions.draftVariant, visibility, fastMode);
  if (canonical(saved.gameOptions) !== canonical({...DEFAULT_GAME_OPTIONS, ...options}) ||
      players.some((p, i) => p.color !== saved.players[i].color)) throw incompatible();
  checkCards(saved);
}

// A submitted "or" contains a numeric index. Reordering two options could
// otherwise make a valid old request execute a different action. Card names,
// space IDs and player colors are already explicit in their responses.
function choice(input) {
  if (!input) return null;
  if (!input.options) return input.type;
  return [input.type, input.options.map(option => [choiceTitle(option.title), choice(option)])];
}

function resumePoint(game, saved) {
  return {
    phase: game.phase,
    generation: game.generation,
    rng: game.rng.serialize(),
    choices: game.players.map(p => choice(p.getWaitingFor())),
    // Compare the actual effects of replay, including private recipients,
    // even if a changed action still produces the same number of messages.
    events: game.gameLog.slice(saved.gameLog.length),
  };
}

export function envelope(game, revision, requestIds, checkpoint) {
  const resume = resumePoint(game, checkpoint.saved);
  return {version, rules, revision, requestIds, ...checkpoint, resume};
}

// The old engine let Vitor open an award picker even after the last award was funded.
export function checkVitor(game, state, seat, card) {
  const player = game.players[seat];
  const event = state.tail[0];
  if (state.tail.length > 1 || !card || !state.requestIds[seat] || state.requestIds.filter(Boolean).length !== 1) {
    throw incompatible();
  }
  if (event) {
    const cmd = {type: 'or', index: 0, response: {type: 'option'}};
    if (event.seat !== seat || canonical(event.cmd) !== canonical(cmd) || event.times.length !== 1) throw incompatible();
    game.log('${0} took the first action of ${1} corporation', b => b.player(player).card(card));
    game.gameLog.at(-1).timestamp = event.times[0];
  }
  if (state.version === 1) return;
  const expected = resumePoint(game, state.saved);
  const title = message('Take first action of ${0} corporation', b => b.card(card));
  expected.choices[seat] = event ? choice(card.initialAction(player)) :
    ['or', [[title, 'option'], ['Pass for this generation', 'option']]];
  if (canonical(expected) !== canonical(state.resume)) throw incompatible();
}

export function checkResume(game, state) {
  if (state.stackRanking && !game.gameOptions.draftVariant) throw incompatible();
  if (state.stackRanking && game.phase === 'drafting') {
    if (game.draftRound !== 1 || !state.ballot || !state.requestIds.some(Boolean)) throw incompatible();
    let expected = beginRanking(game.generation, game.players.map(p => p.draftHand.map(c => c.name)));
    for (const [i, player] of game.players.entries()) {
      if (!player.needsToDraft || !player.getWaitingFor()) throw incompatible();
      for (const cards of state.ballot.orders[i]) {
        expected = rankPack(expected, i, {...nextPack(expected, i), cards});
      }
      if (!!nextPack(expected, i) !== !!state.requestIds[i]) throw incompatible();
    }
    if (canonical(expected) !== canonical(state.ballot)) throw incompatible();
  } else if (state.ballot || game.players.some((p, i) => Boolean(p.getWaitingFor()) !== Boolean(state.requestIds[i]))) {
    throw incompatible();
  }
  if (state.version !== version) return;
  const events = state.resume.events.map(event => event.message === 'There was nobody to steal plants or animals from.'
    ? {...event, message: 'There was nobody to remove plants or animals from.'} : event);
  if (canonical(resumePoint(game, state.saved)) !== canonical({...state.resume, events})) throw incompatible();
}
