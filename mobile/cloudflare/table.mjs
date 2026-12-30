import {advance} from './run-computers.mjs';
import {DurableObject} from 'cloudflare:workers';
import {create, loadTurn, play, preview, inspect, turnWindowFor, requiredRequests} from './engine.mjs';
import {GameLogs} from '../../src/server/routes/GameLogs.ts';
import {historyEntry, recapPreview} from '../server/log.mjs';
import {needsAction, seatOrder} from '../server/turns.mjs';
import {check, requireRanking, respond} from './protocol.mjs';
import {reconcile} from './alerts.mjs';
import {alarmFailure, checkProgress, computerPaused} from './monitor.mjs';

function changeMarker(revision, {players, computerStatus, phase}) {
  // A player can pass before using Vitor. Refresh open action menus once, in any generation.
  const menu = phase === 'action' ? ':v2' : '';
  return revision + ':' + players.filter(seat => seat.joined).length + (computerStatus ? ':' + computerStatus : '') + menu;
}

const nonnegative = value => Number.isSafeInteger(value) && value >= 0;

function validResponseTime({computer, joined, pending, responseTime: time}) {
  if (computer || typeof joined !== 'boolean' || !nonnegative(time?.elapsedMs) || !nonnegative(time.responses)) return false;
  if (pending !== null && (typeof pending !== 'string' || !pending)) return false;
  if (!joined && (time.elapsedMs || time.responses)) return false;
  return joined && pending ? nonnegative(time.startedAt) : time.startedAt === undefined;
}

function trackedSeats({players, responseRevision}, eligible) {
  if (!nonnegative(responseRevision)) return new Set();
  const seats = players.filter((p, i) => validResponseTime(p) && p.responseTime.responses <= responseRevision &&
    eligible(p, i));

  // Each answer commits at least one command. Staged answers can commit several.
  const responses = seats.reduce((n, p) => n + p.responseTime.responses, 0);
  return new Set(responses <= responseRevision ? seats : []);
}

function responseTimeFor(seat, waiting, answered, now) {
  let {elapsedMs, responses, startedAt} = seat.responseTime;
  if (startedAt !== undefined) {
    if (now < startedAt) return;
    if (answered) responses++;
    if (!waiting) elapsedMs += now - startedAt;
  }
  if (!nonnegative(elapsedMs) || !nonnegative(responses)) return;
  return waiting ? {elapsedMs, responses, startedAt: startedAt ?? now} : {elapsedMs, responses};
}

// Never send the internal engine IDs or the other seats' private views to a phone.
function publicView(view, log, table, state) {
  const {id, game, players, thisPlayer, ...rest} = view;
  const {revision} = state;
  const {players: seats, computerStatus} = table;
  rest.turnWindow = turnWindowFor(view, log, state);
  if (rest.waitingFor && rest.turnWindow) rest.recap = recapPreview(rest.turnWindow);
  const {spectatorId, ...board} = game;
  const strip = ({id, discordId, ...player}) => {
    const computer = seats.find(p => p.name === player.name)?.computer;
    return computer ? {...player, computer} : player;
  };
  // Match the lobby's invitation status. A turn owner can differ from the
  // player answering a card, so keep the pending decision metadata private.
  const invitedNames = seats.filter(seat => !seat.joined).map(seat => seat.name);
  const visible = players.map(strip);
  if (game.phase === 'end' && table.phase === 'end' && table.responseRevision === revision) {
    const tracked = trackedSeats(table, p => p.joined && p.pending === null &&
      seats.filter(s => s.name === p.name).length === 1 && visible.filter(v => v.name === p.name).length === 1);
    for (const player of visible) {
      const owner = seats.find(p => p.name === player.name);
      if (!tracked.has(owner)) continue;
      const {elapsedMs, responses} = owner.responseTime;
      player.responseSummary = {elapsedMs, responses};
    }
  }
  return {...rest, marker: changeMarker(revision, table), computerStatus, invitedNames,
    game: board, players: visible, thisPlayer: strip(thisPlayer)};
}

function boardSummary(table, views, prior, move) {
  // On creation the first waits have not started yet. Automatic batches have no human move.
  const required = move?.required ?? (table.phase && table.responseRevision !== undefined ? requiredRequests(prior) : undefined);
  const now = Date.now();
  table.phase = views[0].game.phase;
  table.generation = views[0].game.generation;
  const active = views[0].players.find(p => p.isActive);
  const waiting = views.filter(needsAction);
  table.waiting = table.phase === 'action' && waiting.length === 1 && waiting[0].color === active?.color &&
    !table.players.find(p => p.name === active.name)?.computer ? active.name : undefined;
  const tracked = trackedSeats(table, (p, i) => prior.saved.players[i]?.name === p.name &&
    p.pending === (required?.[i] ?? null) &&
    responseTimeFor(p, false, false, now));
  table.players.forEach((player, i) => {
    const pending = needsAction(views[i]) ? views[i].requestId : null;
    if (!tracked.has(player)) {
      delete player.responseTime;
    } else {
      player.responseTime = responseTimeFor(player, player.joined && pending, player === move?.seat, now);
    }
    player.pending = pending;
  });
}

// Count invited humans too. Joining, signing out or muting never changes
// whether another human is part of this game.
function solo(table) {
  return table.players.filter(p => !p.computer).length === 1;
}

function summary(table, seat) {
  const {id, title, players, phase, generation} = table;
  // The directory checks this exact order when retrying an interrupted create.
  // Existing saves already have the original order and no inviteIndex.
  const invites = players[0].inviteIndex === undefined ? players :
    [...players].sort((a, b) => a.inviteIndex - b.inviteIndex);
  const game = {
    id, title, host: invites[0].name, joined: seat.joined,
    ...(solo(table) ? {solo: true, muted: true} : {muted: seat.muted}),
    names: invites.map(p => ({name: p.name, joined: Number(p.joined), computer: p.computer})),
  };
  if (seat.joined) Object.assign(game, {phase, generation, turn: !!seat.pending});
  if (seat.joined && !seat.pending && table.waiting && players.every(p => p.joined)) game.waiting = table.waiting;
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

  plan(table, actor, created) {
    // Reconcile against no recipients to discard any existing jobs, including
    // reminders. Keep computer continuation alarms independent of alerts.
    if (solo(table)) return reconcile(table.jobs, [], Date.now(), this.live);
    const seats = table.players.filter(p => !p.computer).map(p => ({
      ...p.profile, name: p.name, joined: p.joined, muted: p.muted,
      requestId: p.pending, suppressInitial: p.name === actor && (created || !this.live),
      awaitScreen: p.name === actor && !created && this.live,
    }));
    return reconcile(table.jobs, seats, Date.now(), this.live);
  }

  async persist(table, state, actor, created) {
    if (this.live) checkProgress(table);
    const {jobs, due, sent} = this.plan(table, actor, created);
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
    if (table.computerStatus === 'playing') await this.ctx.storage.setAlarm(Date.now());
    else if (due === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(due);
  }

  async progress(table, state, actor, move) {
    const prior = move?.prior ?? state;

    // An older writer may have advanced the game without recording its waits.
    if (table.responseRevision !== prior.revision) delete table.responseRevision;
    const next = advance(state, table.players);
    table.computerStatus = next.status;
    if (next.status === 'paused') computerPaused(table.id, next.category, next.version);
    const {views, log} = inspect(next.state,true);
    boardSummary(table, views, prior, move);
    if (table.responseRevision !== undefined) table.responseRevision = next.state.revision;
    await this.persist(table, next.state, actor, move?.created);
    return {views, log, state: next.state};
  }

  static seatOrder = seatOrder;

  initialize(id, title, profiles, draft, showVP = 'yours', claims = [], actor) {
    return respond(async () => {
      check(!this.sql.exec('SELECT id FROM game LIMIT 1').toArray().length, 'Table already exists.', 409);
      const invites = profiles.map((p, inviteIndex) => ({
        ...p, inviteIndex, joined: inviteIndex === 0 || !!p.computer || claims.includes(p.name), muted: false, alerts: [],
        pending: null, ...(!p.computer && {responseTime: {elapsedMs: 0, responses: 0}}),
      }));
      // Shuffle once, before dealing. All private views and computer turns use this order.
      const players = this.constructor.seatOrder(invites);
      const state = create(players.map(p => p.name), draft, showVP);
      const table = {id, title, players, jobs: [], responseRevision: state.revision};
      if (draft === 'stack') table.stackRanking = true;
      // A link game starts while its host can be away.
      await this.progress(table, state, actor ?? (this.live ? invites[0].name : undefined), {created: true});
      return {};
    });
  }

  isPending(name, requestId, kind, version) {
    return this.live && this.plan(this.metadata()).sent.some(job => job.name === name &&
      job.requestId === requestId && job.kind === kind && job.version === version);
  }

  async alarm() {
    const table = this.metadata();
    if (table.computerStatus === 'playing') {
      const state = loadTurn(JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state));
      await this.progress(table, state);
      // persist reschedules the next batch or the earliest human alert.
      await this.env.DIRECTORY.getByName('friends').computerChanged(table.id);
      return;
    }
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
        const attempts = table.jobs.find(j => j.name === name && j.requestId === requestId)?.unpublished;
        result = await this.env.DIRECTORY.getByName('friends').deliver({...job, table: table.id, attempts});
      } catch (error) {
        alarmFailure(table.id);
        throw error;
      }
      const current = this.metadata();
      const seat = current.players.find(p => p.name === name);
      // A missed settings update would otherwise reject every alert until the player returns.
      if (result.profile?.version > seat.profile.version) seat.profile = result.profile;
      const pending = current.jobs.find(j => j.name === name && j.requestId === requestId);
      if (!pending || !this.isPending(name, requestId, kind, version)) continue;
      pending.unpublished = result.unpublished ? (pending.unpublished ?? 0) + 1 : undefined;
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
      check(seat && !seat.computer, 'Table unavailable.', 404);
      const updated = profile && profile.version > seat.profile.version;
      if (updated) seat.profile = profile;
      if (path === '/summary') {
        // A host can recover a frozen deal long after publication retries have paused.
        const resume = body.publishing && table.jobs.some(job => job.unpublished);
        if (resume) for (const job of table.jobs) {
          if (!job.unpublished) continue;
          delete job.unpublished;
          delete job.stoppedVersion;
          job.retryAt = Date.now() + 60000;
        }
        if (updated || resume) await this.persist(table);
        else if (this.live) checkProgress(table);
        return summary(table, seat);
      }
      if (table.stackRanking && (path === '/join' || path === '/view')) requireRanking(body.supportsStackRanking);
      if (path === '/join') {
        if (!seat.joined) {
          seat.responseTime = validResponseTime(seat) ? responseTimeFor(seat, seat.pending, false, Date.now()) : undefined;
        }
        seat.joined = true;
        await this.persist(table);
        return {};
      }
      check(seat.joined, 'Accept the invitation first.', 403);
      if (path === '/changes') {
        const {revision} = this.sql.exec("SELECT json_extract(state, '$.revision') AS revision FROM game WHERE id=1").one();
        const changed = body.marker !== changeMarker(revision, table);
        const job = table.jobs.find(j => j.name === name && j.requestId === seat.pending);
        // Only an open app watches the current screen. Its reminder starts now.
        if (!changed && job?.unseen && job.notifiedAt === null) {
          delete job.unseen;
          job.notifiedAt = Date.now();
          job.retryAt = null;
          await this.persist(table);
        }
        return {changed};
      }
      if (path === '/mute') {
        check(typeof body.muted === 'boolean', 'Choose a mute setting.');
        seat.muted = solo(table) || body.muted;
        await this.persist(table);
        return {};
      }
      const state = loadTurn(JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state));
      if (path === '/preview') {
        check(state.requestIds[index] && state.requestIds[index] === body.requestId,
          'This turn has changed. Refresh to continue.', 409);
        return preview(state, index, body.actions);
      }
      if (path === '/move' || path === '/retry-computer') {
        let next = state;
        let move;
        if (path === '/move') {
          check(state.requestIds[index] && state.requestIds[index] === body.requestId,
            'This turn has changed. Refresh to continue.', 409);
          move = {prior: state, seat};
          next = play(state, index, body.action, required => {move.required = required;});
        } else {
          check(table.computerStatus === 'paused' &&
            body.marker === changeMarker(state.revision, table),
          'This turn has changed. Refresh to continue.', 409);
        }
        const result = await this.progress(table, next, name, move);
        return publicView(result.views[index], result.log, table, result.state);
      }
      const {views, log} = inspect(state,true);
      const view = views[index];
      if (updated) await this.persist(table);
      if (path === '/view') return publicView(view, log, table, state);
      check(path === '/activity', 'Unknown route.', 404);
      check(Number.isInteger(body.generation) && body.generation >= 1 && body.generation <= table.generation,
        'Unknown generation.');
      return new GameLogs().getLogsForGameView(view.id, {gameLog: log}, body.generation)
        .map(entry => historyEntry(entry, view.players, view.color)).reverse();
    });
  }
}
