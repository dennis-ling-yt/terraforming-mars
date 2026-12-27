// This entry point is bundled only by the loopback test runner. Tests can read
// the next UI steps, but only real client requests advance either player's seat.
import gateway, {Directory as Accounts, Table as Match} from '../../cloudflare/worker.mjs';
import {inspect, play, preview} from '../../cloudflare/engine.mjs';
import {messageText} from '../../src/game.ts';
import {decide} from '../../src/decisions.ts';
import {dealDirectors, directorStep, directorsTable} from './directors.mjs';
import {deal, dealProjects, projectStep, projectTable} from './projects.mjs';

function check(ok, message) {
  if (!ok) throw Error(message);
}

function strategy(view, prompt, taps) {
  const {type, options, cards} = prompt;
  const choose = name => taps.push('select.' + name);
  switch (type) {
    case 'initialCards': {
      const children = options.map((o, i) => {
        const names = o.cards.slice(0, o.min).map(c => c.name);
        names.forEach(choose);
        return {cards: names};
      });
      taps.push('turn.submit');
      return {children};
    }
    case 'card': {
      const names = cards.filter(c => !c.isDisabled).slice(0, prompt.min).map(c => c.name);
      names.forEach(choose);
      return {cards: names};
    }
    case 'space': {
      const value = prompt.spaces[0];
      taps.push('map.' + value);
      return {value};
    }
    case 'option':
    case 'payment':
      return {};
    case 'or': {
      const g = view.game;
      const projects = options.findIndex(o => messageText(o.title) === 'Standard projects');
      const name = [g.oceans < 9 && 'Aquifer', g.temperature < 8 && 'Asteroid:SP',
        g.oxygenLevel < 14 && 'Greenery'].find(n => n && options[projects]?.cards?.some(c =>
          c.name === n && !c.isDisabled && c.calculatedCost <= view.thisPlayer.megacredits));
      let index = name ? projects : options.findIndex(o =>
        /Pass for this generation|Done|Finish placing|Skip/.test(messageText(o.title)));
      if (index < 0) index = options.findIndex(o => o.type === 'space');
      check(index >= 0, 'Unhandled action menu');
      taps.push('option.' + index);
      if (name) choose(name);
      return {index, children: {[index]: name ? {cards: [name]} : strategy(view, options[index], taps)}};
    }
    default: throw Error('Unexpected decision: ' + type);
  }
}

export class Directory extends Accounts {
  async create(name, body) {
    check(body.requestId, 'No creation request ID');
    const result = await super.create(name, body);
    const games = this.sql.exec('SELECT COUNT(DISTINCT game) AS n FROM memberships').one().n;
    check(games === 1, 'A duplicate table was created');
    // Lose the first response after committing the table. The user retries
    // through the same form, using the ID persisted in the native keychain.
    const lost = await this.ctx.storage.get('lostCreate');
    if (!lost) {
      await this.ctx.storage.put('lostCreate', body.requestId);
      throw Error('Simulated lost acknowledgment');
    }
    check(lost === body.requestId, 'A retry changed the creation request ID');
    await this.ctx.storage.put('created', true);
    return result;
  }

  async progress() {
    const row = this.sql.exec('SELECT game FROM memberships LIMIT 1').toArray()[0];
    // Hold the guest back until the host has retried, or a quick guest accepts before the host sees the invitation.
    if (!row || !await this.ctx.storage.get('created')) return {status:'register', users:this.sql.exec('SELECT count(*) AS n FROM users').one().n};
    return this.table(row.game).qaProgress();
  }
}

export class Table extends Match {
  // Current clients generate titles. Use the local runner's scenario instead.
  // Direct engine fixtures also exercise existing games with named tables.
  nativeDeal() {
    if (this.env.QA_NATIVE_DEAL) return this.env.QA_NATIVE_DEAL;
    const title = this.metadata().title;
    return title === projectTable ? 'projects' : title === directorsTable ? 'directors' :
      title === 'Director shortfall' ? 'shortfall' : title === 'Last generation' ? 'scoring' : 'opening';
  }

  // Native scripts deal specific cards to each test account.
  static seatOrder = players => players;

  async initialize(...args) {
    const result = await super.initialize(...args);
    if (result.status !== 200) return result;
    const state = this.snapshot();
    if (this.nativeDeal() === 'projects') {
      dealProjects(state.saved);
    } else if (this.nativeDeal() === 'directors') {
      dealDirectors(state.saved);
    } else {
      deal(state.saved, 'Corporation', [['CrediCor'], ['Helion']]);
      deal(state.saved, 'Prelude', [['Great Aquifer', 'Donation'], ['Mining Operations', 'Power Generation']]);
    }
    this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    return result;
  }

  snapshot() {
    return JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state);
  }

  viewReads = {};

  qaProgress(state = this.snapshot()) {
    if (!this.metadata().players.every(p => p.joined)) return {status:'invite'};
    const {views} = inspect(state);
    const {phase, generation, oceans, temperature, oxygenLevel} = views[0].game;
    const info = {revision:state.revision, generation, phase, oceans, temperature, oxygenLevel, viewReads:this.viewReads};
    if (this.nativeDeal() === 'projects') return {...info, ...projectStep(views, state.revision)};
    if (this.nativeDeal() === 'directors') return {...info, ...directorStep(views, state.revision)};
    if (phase === 'end') {
      const scores = views.map(v => v.thisPlayer.victoryPointsBreakdown.total);
      check(oceans === 9 && temperature === 8 && oxygenLevel === 14 && scores.every(s => s > 0),
        'Invalid final terraforming or scores');
      return {...info, status:'end', scores};
    }
    const seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
    check(seat >= 0, 'No required decision');
    const v = views[seat], taps = [];
    const draft = strategy(v, v.waitingFor, taps);
    const {response} = decide(v, v.waitingFor, draft);
    check(response, 'Invalid UI plan');
    // A paired full-game client needs the same deterministic legal taps
    // while the Worker is still waiting for a single atomic submission.
    const part = response.type === 'or' ? response.response : response;
    const prompt = response.type === 'or' ? v.waitingFor.options[response.index] : v.waitingFor;
    const selected = part.card ?? part.cards?.[0];
    let stages;
    if (prompt.cards?.some(c => c.name === selected && c.stage)) {
      stages = [];
      const actions = [response];
      for (;;) {
        const next = preview(state, seat, actions).prompt;
        if (!next) break;
        const planned = [];
        const answer = decide(v, next, strategy(v, next, planned)).response;
        check(answer, 'Invalid staged UI plan');
        stages.push(planned);
        actions.push(answer);
      }
    }
    return {...info, status:'turn', seat, type:v.waitingFor.type, taps, stages, response};
  }

  async seat(path, name, profile, body) {
    if (path === '/view') this.viewReads[name] = (this.viewReads[name] ?? 0) + 1;
    if (path === '/move') {
      // Keep the original one-response oracle for every part of a batch.
      // Advance only a local copy when we need to check another response.
      const actions = body.action.type === 'staged' ? body.action.actions : [body.action];
      let state = this.snapshot();
      // Let the real table reject stale IDs before checking the next planned input.
      const players = this.metadata().players;
      const index = players.findIndex(p => p.name === name);
      if (!state.requestIds[index] || state.requestIds[index] !== body.requestId)
        return super.seat(path, name, profile, body);
      for (const [i, action] of actions.entries()) {
        const {seat, response} = this.qaProgress(state);
        check(players[seat].name === name, 'Unexpected acting seat');
        check(JSON.stringify(action) === JSON.stringify(response), 'Native controls submitted a different choice');
        if (i + 1 < actions.length) state = play(state, seat, action);
      }
    }
    return super.seat(path, name, profile, body);
  }
}

export default {
  async fetch(request, env) {
    if (env.MARS_LOCAL !== 'pilot') return new Response(null, {status:403});
    if (new URL(request.url).pathname === '/qa') {
      const {response, ...progress} = await env.DIRECTORY.getByName('friends').progress();
      return Response.json(progress, {headers:{'Cache-Control':'no-store'}});
    }
    return gateway.fetch(request, env);
  },
};
