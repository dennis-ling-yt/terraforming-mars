// Loaded only by the temporary Wi-Fi partner. No test routes on the phone listener.
import gateway from '../../cloudflare/worker.mjs';
import {inspect, play} from '../../cloudflare/engine.mjs';
import {emptyPayment} from '../../src/game.ts';
import {deal} from './projects.mjs';
import {decide} from '../../src/decisions.ts';
import {selection} from '../selection.mjs';
import {Table as Fixture} from './fixture.mjs';
export {Directory} from './fixture.mjs';

// Start with the opening fixture. Use legal standard projects to finish the
// tracks with sol alone, leaving luna passed and the next award price visible.
function lastTurn(state) {
  for (let i = 0; i < 300; i++) {
    const {views} = inspect(state);
    const seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
    if (seat < 0) throw Error('Missed the last action phase');
    const view = views[seat];
    const {game, waitingFor: prompt} = view;
    const pass = prompt.options?.findIndex(o => o.buttonLabel === 'Pass') ?? -1;
    const alone = game.passedPlayers.includes(views[1].color);
    if (seat === 0 && pass >= 0 && game.oxygenLevel === 14) {
      if (!alone || game.temperature !== 8 || game.oceans !== 9 ||
          view.thisPlayer.terraformRating !== 62 || view.thisPlayer.megacredits < 22)
        throw Error('Unexpected last turn');
      return state;
    }
    // Reserve Greenery (23), Landlord (8) and enough for the next award
    // menu (14) even before CrediCor's rebate. Claim Terraformer instead.
    const save = game.oxygenLevel === 13 && (!alone || view.thisPlayer.megacredits < 23 + 8 + 14);
    const draft = pass >= 0 && (seat === 1 || save) ? {index: pass} : selection(view, prompt);
    const {response} = decide(view, prompt, draft);
    if (!response) throw Error('Invalid scoring fixture move');
    state = play(state, seat, response);
  }
  throw Error('Scoring fixture exceeded its move bound');
}

function scoreStep(views, state, start) {
  const {game, waitingFor: prompt, thisPlayer: sol} = views[0];
  const step = state.revision - start.revision;
  const points = sol.victoryPointsBreakdown;
  if (step >= 1 && game.awards.find(a => a.name === 'Landlord')?.playerName !== 'sol')
    throw Error('Wrong award funder');
  if (step >= 2 && game.milestones.find(m => m.name === 'Terraformer')?.playerName !== 'sol')
    throw Error('Wrong milestone owner');
  if (step <= 2 && sol.megacredits !== start.cash - step * 8) throw Error('Wrong goal fee');
  if (game.phase === 'end') {
    // All 42 increases and 14 greenery tiles belong to sol. No scoring cards.
    if (![3, 4].includes(step) || points.terraformRating !== 62 || points.greenery !== 14 ||
        points.awards !== 5 || points.milestones !== 5 || points.total !== 86 ||
        views[1].thisPlayer.victoryPointsBreakdown.total !== 20) throw Error('Unexpected final scores');
    return {status: 'scoringComplete', revision: state.revision};
  }
  const options = prompt?.options ?? [];
  const goal = ['Landlord', 'Terraformer'][step];
  const index = goal ? options.findIndex(o => o.options?.some(p => p.goal && p.title === goal)) :
    options.findIndex(o => o.title === (step === 2 ? 'Pass for this generation' : "Don't place a greenery"));
  if (index < 0 || step > 3) throw Error('Unexpected scoring choice');
  const option = {type: 'option'};
  const response = goal ? {type: 'or', index: options[index].options.findIndex(o => o.title === goal),
    response: option} : option;
  return {status: 'turn', seat: 0, revision: state.revision, response: {type: 'or', index, response}};
}

// Use legal opening choices to reach a Director offer that is 3 M€ short.
const complex = 'Industrial Complex';
const select = (...cards) => ({type: 'card', cards});
function shortfallOffer(state) {
  const saved = state.saved;
  const corps = [['Helion'], ['PhoboLog']];
  const preludes = [['Board of Directors', 'Mohole'], ['Biofuels', 'Power Generation']];
  deal(saved, 'Corporation', corps);
  deal(saved, 'Prelude', [preludes[0], [...preludes[1], complex]]);
  const other = saved.players[1].dealtPreludeCards;
  const pile = saved.preludeDeck.drawPile;
  [other[2], pile[pile.length - 1]] = [pile.at(-1), other[2]];
  const projects = [saved.players[0].dealtProjectCards.slice(0, 6), []];
  for (const seat of [0, 1]) {
    state = play(state, seat, {type: 'initialCards', responses:
      [corps, preludes, projects].map(cards => select(...cards[seat]))});
  }
  for (const seat of [0, 1]) {
    for (const name of preludes[seat]) state = play(state, seat, select(name));
  }
  const index = inspect(state).views[0].waitingFor.options.findIndex(o => o.selectBlueCardAction);
  return play(state, 0, {type: 'or', index, response: select('Board of Directors')});
}

function shortfallStep(state) {
  const {revision} = state;
  const {thisPlayer: me, waitingFor} = inspect(state).views[0];
  const directors = me.tableau.find(c => c.name === 'Board of Directors').resources;
  if (me.heat !== 3 || me.steelProduction !== 0 || me.tableau.some(c => c.name === complex) ||
      me.megacredits !== (revision === 9 ? 27 : 24) || directors !== (revision === 9 ? 3 : 4))
    throw Error('Unexpected payment or production');
  if (revision === 9) return {status: 'shortfallComplete', revision};
  if (revision === 7 && waitingFor.director?.shortfall === 3)
    return {status: 'turn', seat: 0, revision, response: select(complex)};
  if (revision === 8 && waitingFor.type === 'payment')
    return {status: 'turn', seat: 0, revision, response: {type: 'payment', payment: {...emptyPayment(), megacredits: 12}}};
  throw Error('Unexpected Director choice');
}

export class Table extends Fixture {
  async initialize(...args) {
    const result = await super.initialize(...args);
    if (result.status !== 200) return result;
    if (args[1] === 'Director shortfall') {
      await this.progress(this.metadata(), shortfallOffer(this.snapshot()));
      return result;
    }
    if (args[1] !== 'Last generation') return result;
    const table = this.metadata();
    const state = lastTurn(this.snapshot());
    const {views, log} = inspect(state);
    table.scoring = {cash: views[0].thisPlayer.megacredits, revision: state.revision};
    table.phase = views[0].game.phase;
    table.generation = views[0].game.generation;
    table.players.forEach((p, i) => {
      p.pending = state.requestIds[i];
      p.lastMoveLogLength = log.length;
    });
    await this.persist(table, state);
    return result;
  }

  qaProgress(state = this.snapshot()) {
    const table = this.metadata();
    if (table.title === 'Director shortfall') return shortfallStep(state);
    if (!table.scoring || !table.players.every(p => p.joined)) return super.qaProgress(state);
    return scoreStep(inspect(state).views, state, table.scoring);
  }
}

export default {
  async fetch(request, env) {
    if (env.MARS_LOCAL !== 'pilot') return new Response(null, {status: 403});
    if (new URL(request.url).pathname !== '/qa') return gateway.fetch(request, env);
    const {response, seat, revision, oceans, status} = await env.DIRECTORY.getByName('friends').progress();
    return Response.json({seat, revision, oceans, status, guestAction: seat === 1 ? response : undefined});
  },
};
