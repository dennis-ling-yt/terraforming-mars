import gateway, {Directory, Table as Game} from '../worker.mjs';
import {GameLogs, inspect, loadTurn} from '../rules.mjs';
import {publicView} from '../table.mjs';
import {choices} from '../computer.mjs';
import {activityEntry} from '../../server/log.mjs';
import {needsAction} from '../../server/turns.mjs';
import {SeededRandom} from '../../../src/common/utils/Random.ts';
import {Game as Rules} from '../../../src/server/Game.ts';
export {Directory};

let restores = 0;
const {deserialize} = Rules;
Rules.deserialize = (...args) => {
  restores++;
  return deserialize.apply(Rules, args);
};

// Deal the same games every time.
function seed(value) {
  const random = new SeededRandom(value);
  const word = () => Math.floor(random.next() * 2 ** 32);
  crypto.getRandomValues = list => list.map(word);
  crypto.randomUUID = () => [0, 0, 0, 0].map(() => word().toString(16).padStart(8, '0')).join('')
    .replace(/(.{8})(.{4}).(.{3}).(.{3})(.{12})/, '$1-$2-4$3-8$4-$5');
}

let timers = true;
const written = {game: 0, views: 0};

// Whatever the service would write to its logs.
const logs = [];
for (const level of ['log', 'info', 'warn', 'error']) console[level] = (...args) => logs.push(args);

// Lose chosen calls and writes, and note how each batch ran.
export class Table extends Game {
  runs = [];
  lost = {};

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = {exec: (query, ...values) => {
      if (this.lost.views && query.startsWith('INSERT OR REPLACE INTO views')) throw Error('Lost');
      const cursor = ctx.storage.sql.exec(query, ...values);
      for (const name of ['views', 'game']) if (query.includes(name + ' VALUES')) written[name] += cursor.rowsWritten;
      return cursor;
    }};
  }

  prepareSoon() {
    if (timers) super.prepareSoon();
  }

  row() {
    return this.sql.exec('SELECT state, meta FROM game WHERE id=1').one();
  }

  // What each seat gets from nothing but the stored game, every seat at once.
  fresh() {
    const row = this.row();
    const table = JSON.parse(row.meta);
    const state = loadTurn(JSON.parse(row.state));
    const {views, log} = inspect(state, true);
    const page = (view, generation) => new GameLogs().getLogsForGameView(view.id, {gameLog: log}, generation)
      .map(entry => activityEntry(entry, view.players, true)).reverse();
    return {
      ...row,
      seats: table.players.map(({name, computer, joined}, i) => ({name, reads: !computer && joined,
        view: publicView(views[i], log, table, state),
        pages: Array.from({length: views[i].game.generation}, (_, n) => page(views[i], n + 1))})),
      summary: {phase: table.phase, generation: table.generation, pending: table.players.map(p => p.pending)},
      expected: {phase: views[0].game.phase, generation: views[0].game.generation,
        pending: views.map(v => needsAction(v) ? v.requestId : null)},
    };
  }

  async noted(run, call) {
    this.runs.push(run);
    const from = this.revision();
    const before = restores;
    try {
      return await call();
    } finally {
      Object.assign(run, {choices: this.revision() - from, restores: restores - before});
    }
  }

  revision() {
    const row = this.sql.exec("SELECT json_extract(state, '$.revision') AS revision FROM game").toArray()[0];
    return row?.revision ?? 0;
  }

  take(kind) {
    const lost = this.lost[kind];
    delete this.lost[kind];
    return lost;
  }

  seat(path, name, profile, body, careful) {
    if (path !== '/move' && path !== '/retry-computer') return super.seat(path, name, profile, body, careful);
    return this.noted({path, careful}, () => {
      const lost = this.take('call');
      if (lost === 'throw') throw Error('Lost');
      if (lost) return {status: lost, data: {message: 'Lost'}};
      return super.seat(path, name, profile, body, careful);
    });
  }

  alarm(info) {
    return this.noted({path: 'alarm', retry: !!info?.isRetry}, () => super.alarm(info));
  }

  async persist(...args) {
    if (this.take('write')) throw Error('Lost');
    await super.persist(...args);
    if (!this.take('hold')) return;
    const {promise, resolve} = Promise.withResolvers();
    this.release = resolve;
    await promise;
  }

  build(...args) {
    super.build(...args);
    if (this.take('build')) throw Error('Lost');
  }

  async fixture({lost, computers, step, restart, fresh, row, replace, seat, release, count, sql}) {
    Object.assign(this.lost, lost);
    if (step) this.prepare();
    if (seat) return this.seat(...seat);
    if (release) this.release();
    if (count) return {restores, logs, written};
    if (sql) return this.sql.exec(...sql).toArray();
    if (fresh) return this.fresh();
    if (row) return this.row();
    if (replace) for (const [column, text] of Object.entries(replace)) this.sql.exec('UPDATE game SET ' + column + '=?', text);
    if (restart) {
      await this.ctx.storage.sync();
      this.ctx.abort();
    }
    if (computers) {
      const table = this.metadata();
      for (const player of table.players) Object.assign(player, {computer: 'normal', strategyVersion: 1});
      table.computerStatus = 'playing';
      this.sql.exec('UPDATE game SET meta=? WHERE id=1', JSON.stringify(table));
      await this.ctx.storage.setAlarm(Date.now());
    }
    return this.runs;
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/fixture') return gateway.fetch(request, env);
    const {id, ...body} = await request.json();
    if (body.seed !== undefined) seed(body.seed);
    if (body.timers !== undefined) timers = body.timers;
    if (body.choices) return Response.json(choices(body.choices, 'normal').slice(0, 32));
    if (!id) return Response.json({});
    const answer = env.TABLE.getByName(id).fixture(body);
    return Response.json(body.restart ? await answer.catch(() => ({})) : await answer);
  },
};
