import {DurableObject} from 'cloudflare:workers';
import {create, play, inspect, recapFor} from './engine.mjs';
import {GameLogs} from '../../src/server/routes/GameLogs.ts';
import {activityEntry} from '../server/log.mjs';
import {needsAction} from '../server/turns.mjs';
import {check, respond} from './protocol.mjs';
import {reconcile} from './alerts.mjs';
import {alarmFailure, checkProgress} from './monitor.mjs';

function changeMarker(revision, seats) {
  return revision + ':' + seats.filter(seat => seat.joined).length;
}

// Never send the internal engine IDs or the other seats' private views to a phone.
function publicView({id, game, players, thisPlayer, ...rest}, log, seat, seats, revision) {
  if (rest.waitingFor && rest.waitingFor.type !== 'initialCards') {
    rest.recap = recapFor(id, players, log, seat.lastMoveLogLength);
  }
  const {spectatorId, ...board} = game;
  const strip = ({id, discordId, ...player}) => player;
  // Match the lobby's invitation status. A turn owner can differ from the
  // player answering a card, so keep the pending decision metadata private.
  const invitedNames = seats.filter(seat => !seat.joined).map(seat => seat.name);
  return {...rest, marker: changeMarker(revision, seats), invitedNames,
    game: board, players: players.map(strip), thisPlayer: strip(thisPlayer)};
}

function boardSummary(table, views) {
  table.phase = views[0].game.phase;
  table.generation = views[0].game.generation;
  table.players.forEach((player, i) => {
    player.pending = needsAction(views[i]) ? views[i].requestId : null;
  });
}

function summary(table, seat) {
  const {id, title, players, phase, generation} = table;
  const game = {
    id, title, host: players[0].name, joined: seat.joined, muted: seat.muted,
    names: players.map(p => ({name: p.name, joined: Number(p.joined)})),
  };
  if (seat.joined) Object.assign(game, {phase, generation, turn: !!seat.pending});
  return {game, alerts: seat.alerts.map(alert => ({...alert, table: id, title}))};
}

export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.live = env.MARS_LOCAL !== 'pilot';
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY, state TEXT, meta TEXT)');
  }

  // The lobby and alarms can work from metadata alone. A play reads a fresh
  // snapshot, and runs to the storage writes without yielding to another move.
  metadata() {
    return JSON.parse(this.sql.exec('SELECT meta FROM game WHERE id=1').one().meta);
  }

  plan(table, actor) {
    const seats = table.players.map(p => ({
      ...p.profile, name: p.name, joined: p.joined, muted: p.muted,
      requestId: p.pending, suppressInitial: p.name === actor,
    }));
    return reconcile(table.jobs, seats, Date.now(), this.live);
  }

  async persist(table, state, actor) {
    if (this.live) checkProgress(table);
    const {jobs, due, sent} = this.plan(table, actor);
    table.jobs = jobs;
    for (const {name, kind, at} of this.live ? [] : sent) {
      const player = table.players.find(p => p.name === name);
      player.alerts.unshift({id: crypto.randomUUID(), kind, at});
      player.alerts.length = Math.min(player.alerts.length, 30);
    }
    // Durable Object writes without an intervening await are one atomic batch.
    // Store delivery jobs and pending decisions with the move. No
    // remote calls or real notification side effects occur during replay.
    const meta = JSON.stringify(table);
    if (state) {
      this.sql.exec('INSERT OR REPLACE INTO game VALUES (1,?,?)', JSON.stringify(state), meta);
    } else {
      this.sql.exec('UPDATE game SET meta=? WHERE id=1', meta);
    }
    if (due === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(due);
  }

  initialize(id, title, profiles, draft, showVP = 'yours') {
    return respond(async () => {
      check(!this.sql.exec('SELECT id FROM game LIMIT 1').toArray().length, 'Table already exists.', 409);
      const players = profiles.map((p,i) => ({...p, joined: i === 0, muted: false, alerts: []}));
      const table = {id, title, players, jobs: []};
      const state = create(players.map(p => p.name), draft, showVP);
      boardSummary(table, inspect(state).views);
      // The host is already in the app. Only schedule a reminder for this decision.
      await this.persist(table, state, this.live ? players[0].name : undefined);
      return {};
    });
  }

  isPending(name, requestId, kind, version) {
    return this.live && this.plan(this.metadata()).sent.some(job => job.name === name &&
      job.requestId === requestId && job.kind === kind && job.version === version);
  }

  async alarm() {
    const table = this.metadata();
    if (!this.live) return this.persist(table);
    // Keep a recovery alarm in storage while the provider request is in flight.
    // Never write a pre-await snapshot back over a move or settings change.
    const ready = this.plan(table).sent;
    if (ready.length) await this.ctx.storage.setAlarm(Date.now() + 60000);
    for (const job of ready) {
      const {name, requestId, kind, version} = job;
      if (!this.isPending(name, requestId, kind, version)) continue;
      let result;
      try {
        result = await this.env.DIRECTORY.getByName('friends').deliver({...job, table: table.id});
      } catch (error) {
        alarmFailure(table.id);
        throw error;
      }
      const current = this.metadata();
      const pending = current.jobs.find(j => j.name === name && j.requestId === requestId);
      if (!pending || !this.isPending(name, requestId, kind, version)) continue;
      pending.retryAt = result.retryAt;
      if (result.retryAt === null) {
        if (!result.accepted) pending.stoppedVersion = version;
        else if (kind === 'turn') pending.notifiedAt = result.acceptedAt;
        else pending.reminded = true;
      }
      await this.persist(current);
    }
    await this.persist(this.metadata());
  }

  seat(path, name, profile, body) {
    return respond(async () => {
      const table = this.metadata();
      const index = table.players.findIndex(p => p.name === name);
      const seat = table.players[index];
      check(seat, 'Table unavailable.', 404);
      const updated = profile && profile.version > seat.profile.version;
      if (updated) seat.profile = profile;
      if (path === '/summary') {
        if (updated) await this.persist(table);
        else if (this.live) checkProgress(table);
        return summary(table, seat);
      }
      if (path === '/join') {
        seat.joined = true;
        await this.persist(table);
        return {};
      }
      check(seat.joined, 'Accept the invitation first.', 403);
      if (path === '/changes') {
        const {revision} = this.sql.exec("SELECT json_extract(state, '$.revision') AS revision FROM game WHERE id=1").one();
        return {changed: body.marker !== changeMarker(revision, table.players)};
      }
      if (path === '/mute') {
        check(typeof body.muted === 'boolean', 'Choose a mute setting.');
        seat.muted = body.muted;
        await this.persist(table);
        return {};
      }
      const state = JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state);
      if (path === '/move') {
        check(state.requestIds[index] && state.requestIds[index] === body.requestId,
          'This turn has changed. Refresh to continue.', 409);
        const next = play(state, index, body.action);
        const {views, log} = inspect(next);
        // Commit the acting seat's cursor with the move, even if its reply is lost.
        seat.lastMoveLogLength = log.length;
        boardSummary(table, views);
        await this.persist(table, next, name);
        return publicView(views[index], log, seat, table.players, next.revision);
      }
      const {views, log} = inspect(state);
      const view = views[index];
      if (updated) await this.persist(table);
      if (path === '/view') return publicView(view, log, seat, table.players, state.revision);
      check(path === '/activity', 'Unknown route.', 404);
      check(Number.isInteger(body.generation) && body.generation >= 1 && body.generation <= table.generation,
        'Unknown generation.');
      return new GameLogs().getLogsForGameView(view.id, {gameLog: log}, body.generation)
        .map(entry => activityEntry(entry, view.players)).reverse();
    });
  }
}
