import {createHash} from 'node:crypto';
import {DurableObject} from 'cloudflare:workers';
import {historyEntry, recapPreview} from '../server/log.mjs';
import {seatOrder} from '../server/turns.mjs';
import {colors, fullName} from '../src/game.ts';
import {check, requireRanking, respond} from './protocol.mjs';
import {reconcile} from './alerts.mjs';
import {alarmFailure, checkProgress, computerPaused, prepareFailed, recordFailed} from './monitor.mjs';

const rules = () => require('./rules.mjs');

// The build replaces this with the hash of the whole Worker.
const build = 'MARS_BUILD_ID';

function changeMarker(revision, {players, computerStatus, phase, closed}) {
  // A player can pass before using Vitor. Refresh open action menus once, in any generation.
  const menu = phase === 'action' ? ':v2' : '';
  return revision + ':' + players.filter(seat => seat.joined).length + (computerStatus ? ':' + computerStatus : '') +
    (closed ? ':closed' : '') + menu;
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

// All the metadata that a view can show. A view is built from this, never from the metadata
// itself, so it is up to date exactly while the saved text and these facts are the same.
function shown({players, computerStatus, phase, responseRevision, closed}) {
  return {computerStatus, phase, responseRevision, ...(closed && {closed: true}), players: players.map(
    ({name, joined, computer, pending, responseTime}) => ({name, joined, computer, pending, responseTime}))};
}

// The same view of the same seat has the same version whenever this build makes it. Another build can also
// tell the History of the same game differently, so a phone that is open during an update reads both again.
// The first 8 characters are the build's own. An open page of an earlier generation, which no move changes, follows them.
function versioned(name, text) {
  const version = build.slice(0, 8) + createHash('sha256').update([build, name, text].join('\n')).digest('hex').slice(8);
  return text.slice(0, -1) + ',"version":"' + version + '"}';
}

// The finished text of the view of the seat at `i`, from what inspect returned for `state`.
function finished(table, i, {views, log, summary, state}) {
  return versioned(table.players[i].name, JSON.stringify(publicView(views[i], log, shown(table), state, summary.pending)));
}

function versionOf(text) {
  return text.slice(-66, -2);
}

function genuine(name, text) {
  return versioned(name, text.replace(/,"version":"[0-9a-f]{64}"}$/, '}')) === text;
}

// Never send the internal engine IDs or the other seats' private views to a phone.
// `pending` holds the decisions that the save itself asks for.
export function publicView(view, log, table, state, pending) {
  const {id, game, players, thisPlayer, ...rest} = view;
  const {revision} = state;
  const {players: seats, computerStatus} = table;
  rest.turnWindow = rules().turnWindowFor(view, log, state);
  if (rest.waitingFor && rest.turnWindow) rest.recap = recapPreview(rest.turnWindow);
  const {spectatorId, ...board} = game;
  const strip = ({id, discordId, ...player}) => {
    const computer = seats.find(p => p.name === player.name)?.computer;
    return computer ? {...player, computer} : player;
  };
  // Match the lobby's invitation status. A turn owner can differ from the player answering a card.
  const invitedNames = seats.filter(seat => !seat.joined).map(seat => seat.name);
  const visible = players.map(strip);

  // Say who is waited for and since when, and nothing about the decision.
  const ended = game.phase === 'end';
  if (!table.closed && ended === (table.phase === 'end') && table.responseRevision === revision) {
    const tracked = trackedSeats(table, (p, i) => p.joined && p.pending === pending[i] &&
      seats.filter(s => s.name === p.name).length === 1 && visible.filter(v => v.name === p.name).length === 1);
    for (const player of visible) {
      const owner = seats.find(p => p.name === player.name);
      if (!tracked.has(owner)) continue;
      const {elapsedMs, responses, startedAt} = owner.responseTime;
      if (ended) player.responseSummary = {elapsedMs, responses};
      else player.timeTaken = {total: elapsedMs, since: startedAt};
    }
  }
  if (ended && table.phase === 'end') rest.copy = true;

  // A view keeps its version while nothing happens, so it holds times and never a running clock.
  // The engine writes the last line of its log when the game ends.
  const startedAt = state.saved.createdTimeMs;
  const endedAt = ended ? log.at(-1)?.timestamp : undefined;
  if (nonnegative(startedAt) && (!ended || endedAt >= startedAt)) Object.assign(board, {startedAt, endedAt});
  if (table.closed) {
    delete rest.waitingFor;
    delete rest.requestId;
    delete rest.recap;
  }
  return {...rest, ...(table.closed && {closed: true}), marker: changeMarker(revision, table), computerStatus, invitedNames,
    game: board, players: visible, thisPlayer: strip(thisPlayer)};
}

function boardSummary(table, {phase, generation, active, pending}, prior, seat, required) {
  const now = Date.now();
  table.phase = phase;
  table.generation = generation;
  const waiting = table.players.filter((_, i) => pending[i]);
  table.waiting = phase === 'action' && waiting.length === 1 && waiting[0].name === active && !waiting[0].computer ? active : undefined;
  const tracked = trackedSeats(table, (p, i) => prior.saved.players[i]?.name === p.name &&
    p.pending === (required?.[i] ?? null) &&
    responseTimeFor(p, false, false, now));
  table.players.forEach((player, i) => {
    if (!tracked.has(player)) {
      delete player.responseTime;
    } else {
      player.responseTime = responseTimeFor(player, player.joined && pending[i], player === seat, now);
    }
    player.pending = pending[i];
  });
}

// Count invited humans too. Joining, signing out or muting never changes
// whether another human is part of this game.
function solo(table) {
  return table.players.filter(p => !p.computer).length === 1;
}

function inviteOrder(players) {
  return players[0].inviteIndex === undefined ? players :
    [...players].sort((a, b) => a.inviteIndex - b.inviteIndex);
}

function hostName(table) {
  return inviteOrder(table.players)[0].name;
}

function summary(table, seat, result) {
  const {id, title, players, phase, generation, closed} = table;
  // The directory checks this exact order when retrying an interrupted create.
  // Existing saves already have the original order and no inviteIndex.
  const invites = inviteOrder(players);
  const game = {
    id, title, host: invites[0].name, joined: seat.joined,
    ...(closed && {closed: true}),
    ...(solo(table) ? {solo: true, muted: true} : {muted: seat.muted}),
    names: invites.map(p => ({name: p.name, joined: Number(p.joined), computer: p.computer})),
  };
  if (table.fastMode) game.fastMode = true;
  if (seat.joined) Object.assign(game, {phase, generation, turn: !closed && !!seat.pending});
  if (!closed && seat.joined && !seat.pending && table.waiting && players.every(p => p.joined)) game.waiting = table.waiting;
  if (seat.joined && phase === 'end') {
    if (result?.rows) game.result = result.rows;
  } else if (seat.joined && !closed) {
    const named = player => ({name: player.name, color: colors[players.indexOf(player)]});
    const roster = {color: named(seat).color, players: invites.map(named)};

    // Computers that play or are stuck have their own status.
    game.waits = roster.players.filter((_, i) => invites[i].pending && invites[i] !== seat && !invites[i].computer)
      .map(p => ({name: p.name, label: fullName(roster, p)}));
    game.computerStatus = table.computerStatus;
  }

  // A game that ended before the list showed results has no ranking yet, and one that this build cannot read stays without.
  const unranked = !closed && seat.joined && phase === 'end' && !result?.rows && result?.build !== build;
  return {game, unranked, alerts: seat.alerts.map(alert => ({...alert, table: id, title}))};
}

export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.live = env.MARS_LOCAL !== 'pilot';
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY, state TEXT, meta TEXT)');

    // Finished views for the first request after a quiet period. A game opens without them.
    // The second row holds the final ranking for the list of games.
    try {
      this.sql.exec('CREATE TABLE IF NOT EXISTS views (id INTEGER PRIMARY KEY, row TEXT)');
    } catch { /* Every use of the table expects this. */ }
  }

  // The lobby, joining, muting and most alarms work from metadata alone. Any other request
  // starts at current(), and runs to the storage writes without yielding to another move.
  metadata() {
    return JSON.parse(this.sql.exec('SELECT meta FROM game WHERE id=1').one().meta);
  }

  // Reads the save and drops whatever was kept from another one. This is the only rule that
  // decides if a kept value may be used, so every use of `kept` starts here, again after an
  // await. Compare the whole text: a revision can return with other content after a rollback.
  current() {
    const row = this.sql.exec('SELECT state, meta FROM game WHERE id=1').one();
    const table = JSON.parse(row.meta);
    const other = this.kept?.text !== row.state;
    if (other) this.kept = {text: row.state};
    const facts = JSON.stringify(shown(table));
    if (this.kept.shown !== facts) Object.assign(this.kept, {shown: facts, views: [], stored: false});
    if (other) this.readViews(table);
    return table;
  }

  // Views on disk start with everything that decides them.
  key() {
    return [build, this.kept.shown, this.kept.text, ''].join('\n');
  }

  // Uses the views on disk only if they are whole and prepare() wrote them for exactly this game.
  readViews({players}) {
    try {
      const {row} = this.sql.exec('SELECT row FROM views WHERE id=1').one();
      const key = this.key();
      if (!row.startsWith(key)) return;
      const views = JSON.parse(row.slice(key.length));
      if (views.length === players.length && views.every((text, i) => text === null || genuine(players[i].name, text))) {
        Object.assign(this.kept, {views, stored: true});
      }
    } catch { /* No views, or damaged ones. Build them again. */ }
  }

  parsed() {
    return this.kept.parsed ??= JSON.parse(this.kept.text);
  }

  // A seat is found by its place in the metadata. Refuse a save that seats someone else there.
  state({players}) {
    const state = this.kept.state ??= rules().loadTurn(this.parsed());
    if (JSON.stringify(state.saved.players?.map?.(p => p?.name)) !== JSON.stringify(players.map(p => p.name))) {
      throw rules().incompatible();
    }
    return state;
  }

  build(table, seats) {
    const state = this.state(table);

    // What proved this save is what a read builds, unless loadTurn replaced the save's prompt.
    const made = (state === this.kept.parsed && this.kept.proof) || rules().inspect(state, true, seats);
    this.kept.log = made.log;
    for (const i of seats) {
      this.kept.views[i] = finished(table, i, {...made, state});
      this.kept.stored = false;
    }
  }

  // The finished text of one seat's view.
  view(table, index) {
    if (!this.kept.views[index]) this.build(table, [index]);
    return this.kept.views[index];
  }

  // Finish what the next requests need just after an answer, so that nobody waits for it.
  prepareSoon() {
    if (this.unprepared || Date.now() < this.preparing) return;

    // A canceled request can lose its timeout callback. Do not count on it for longer than this.
    this.preparing = Date.now() + 1000;
    setTimeout(() => {
      this.preparing = 0;
      this.prepare();
    }, 20);
  }

  // Never writes the game row, so a failure in here costs only the time that it would have saved.
  prepare() {
    // A delayed timer can come after another one has failed.
    if (this.unprepared) return;
    let table;
    try {
      table = this.current();
      if (table.computerStatus === 'playing') return;
      const seats = table.players.flatMap((p, i) => p.joined && !p.computer && !this.kept.views[i] ? [i] : []);
      if (seats.length) this.build(table, seats);
      this.kept.proof = undefined;
      if (table.players.some(p => !p.computer && p.pending)) rules().warm(this.state(table));
      if (!this.kept.stored && this.kept.views.some(Boolean)) {
        this.sql.exec('INSERT OR REPLACE INTO views VALUES (1,?)',
          this.key() + JSON.stringify(table.players.map((_, i) => this.kept.views[i] ?? null)));
        this.kept.stored = true;
      }
    } catch {
      this.kept = undefined;
      this.unprepared = true;
      prepareFailed(table?.id);
    }
  }

  // Names the save that a ranking belongs to. A game that was put back can end another way.
  ending() {
    return createHash('sha256').update(this.sql.exec('SELECT state FROM game WHERE id=1').one().state).digest('hex');
  }

  ranking() {
    try {
      const ranking = JSON.parse(this.sql.exec('SELECT row FROM views WHERE id=2').one().row);
      if (ranking.ending === this.ending()) return ranking;
    } catch { /* The game goes on, or it ended before rankings were kept. */ }
  }

  // Keeps the final ranking, or that this build cannot tell it. Never writes the game row.
  keepRanking(view) {
    // Every player reads the same rows, so no label takes the seat of this view for the reader's own.
    const rows = view && rules().finalRanking(view).map(({player, rank}) =>
      ({name: player.name, label: fullName({players: view.players}, player), rank, points: player.victoryPointsBreakdown?.total}));
    const known = !!rows?.length && rows.every(row => row.rank !== undefined);
    this.sql.exec('INSERT OR REPLACE INTO views VALUES (2,?)', JSON.stringify({ending: this.ending(), ...known ? {rows} : {build}}));
    return known;
  }

  // Ranks a game that ended before rankings were kept. Returns whether the list has something new.
  rank() {
    const {kept} = this;
    let view;
    try {
      const table = this.current();
      if (table.phase !== 'end') return false;
      const seat = table.players.findIndex(p => !p.computer);
      view = rules().inspect(this.state(table), true, [seat]).views[seat];
    } catch { /* This build cannot read the game. */ }

    // Other finished games of the same list are read next, so do not hold on to this one.
    if (!kept) this.kept = undefined;
    return this.keepRanking(view);
  }

  plan(table, actor) {
    // Reconcile against no recipients to discard any existing jobs, including
    // reminders. Keep computer continuation alarms independent of alerts.
    if (solo(table) || table.closed) return reconcile(table.jobs, [], Date.now(), this.live);
    const seats = table.players.filter(p => !p.computer).map(p => ({
      ...p.profile, name: p.name, joined: p.joined, muted: p.muted,
      requestId: p.pending, suppressInitial: p.name === actor,
    }));
    return reconcile(table.jobs, seats, Date.now(), this.live);
  }

  async persist(table, state, actor, proof) {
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
      const text = JSON.stringify(state);
      this.sql.exec('INSERT OR REPLACE INTO game VALUES (1,?,?)', text, meta);
      if (!rules().saveRecord(this.ctx.storage, state)) recordFailed(table.id);

      // The phones that this move wakes can use what proved it. As ever, current() decides.
      this.kept = {text, proof};
    } else {
      this.sql.exec('UPDATE game SET meta=? WHERE id=1', meta);
    }
    if (table.computerStatus === 'playing') await this.ctx.storage.setAlarm(Date.now());
    else if (due === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(due);
  }

  async progress(table, state, {actor, move, limit, careful} = {}) {
    const prior = move?.prior ?? state;

    // An older writer may have advanced the game without recording its waits.
    if (table.responseRevision !== prior.revision) delete table.responseRevision;

    // On creation the first waits have not started yet. Automatic batches have no human move.
    // Ask before the computers move on from the game that `prior` stands at.
    const required = move?.required ?? (table.phase && table.responseRevision !== undefined ? rules().requiredRequests(prior) : undefined);
    const next = rules().advance(state, table.players, limit, careful);
    table.computerStatus = next.status;
    if (next.status === 'paused') computerPaused(table.id, next.category, next.version);

    // Never save a game that one of the people in it could not open.
    const people = table.players.flatMap((p, i) => p.computer ? [] : [i]);
    const {views, log, summary} = rules().inspect(next.state, true, people);
    boardSummary(table, summary, prior, move?.seat, required);
    if (table.responseRevision !== undefined) table.responseRevision = next.state.revision;
    const proof = {views, log, summary};
    await this.persist(table, next.state, actor, proof);
    if (summary.phase === 'end') {
      try {
        this.keepRanking(views[people[0]]);
      } catch { /* The list asks for it again. */ }
    }
    return {...proof, state: next.state};
  }

  static seatOrder = seatOrder;

  initialize(id, title, profiles, draft, showVP = 'yours', claims = [], actor, fastMode = false) {
    return respond(async () => {
      check(!this.sql.exec('SELECT id FROM game LIMIT 1').toArray().length, 'Table already exists.', 409);
      const invites = profiles.map((p, inviteIndex) => ({
        ...p, inviteIndex, joined: inviteIndex === 0 || !!p.computer || claims.includes(p.name), muted: false, alerts: [],
        pending: null, ...(!p.computer && {responseTime: {elapsedMs: 0, responses: 0}}),
      }));
      // Shuffle once, before dealing. All private views and computer turns use this order.
      const players = this.constructor.seatOrder(invites);
      const state = rules().create(players.map(p => p.name), draft, showVP, fastMode);
      const table = {id, title, players, jobs: [], responseRevision: state.revision};
      if (draft === 'stack') table.stackRanking = true;
      if (fastMode) table.fastMode = true;
      // A link game starts while its host can be away.
      await this.progress(table, state, {actor: actor ?? (this.live ? invites[0].name : undefined), limit: 12});
      return {};
    });
  }

  isPending(name, requestId, kind, version) {
    return this.live && this.plan(this.metadata()).sent.some(job => job.name === name &&
      job.requestId === requestId && job.kind === kind && job.version === version);
  }

  async alarm(info) {
    const table = this.metadata();
    if (table.closed) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    if (table.computerStatus === 'playing') {
      const state = this.state(this.current());

      // The batch before a retry can have run out of CPU time.
      await this.progress(table, state, {careful: !!info?.isRetry});
      // persist reschedules the next batch or the earliest human alert.
      this.prepareSoon();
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

  seat(path, name, profile, body, careful) {
    return respond(async () => {
      const read = () => ['/summary', '/join', '/mute', '/close'].includes(path) ? this.metadata() : this.current();
      let table = read();

      // A service that cannot load a Fast mode game gives up on the alarm of its computers. Set it again.
      if (table.fastMode && table.computerStatus === 'playing') {
        if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now());
        table = read();
      }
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
        return summary(table, seat, table.phase === 'end' ? this.ranking() : undefined);
      }
      if (path === '/close') {
        check(name === hostName(table), 'Only the host can close this game.', 403);
        if (table.closed) return {};
        check(table.phase !== 'end', 'This game is already finished.', 409);
        table.closed = true;
        delete table.computerStatus;
        delete table.waiting;
        for (const player of table.players) player.pending = null;
        await this.persist(table);
        return {};
      }
      if (table.stackRanking && (path === '/join' || path === '/view')) requireRanking(body.supportsStackRanking);
      if (path === '/join') {
        check(!table.closed, 'This game was closed by the host.', 409);
        if (!seat.joined) {
          seat.responseTime = validResponseTime(seat) ? responseTimeFor(seat, seat.pending, false, Date.now()) : undefined;
        }
        seat.joined = true;
        await this.persist(table);
        if (body.view !== true) return {};

        // Find the seat again in the game as it now is. If it cannot be shown, loading it says why.
        const {supportsStackRanking} = body;
        const {status, data} = await this.seat('/view', name, undefined, {supportsStackRanking});
        return status === 200 ? {view: data} : {};
      }
      check(seat.joined, 'Accept the invitation first.', 403);
      if (path === '/record') {
        check(table.phase === 'end' && this.parsed().saved.phase === 'end', 'Finish the game before copying it.', 409);
        return {text: rules().copyGame(this.ctx.storage, this.state(table), table.stackRanking)};
      }
      if (path === '/changes') {
        if (body.view === true && (!table.stackRanking || body.supportsStackRanking === true)) {
          try {
            const text = this.view(table, index);
            return versionOf(text) === body.base ? {changed: false} : {changed: true, view: JSON.parse(text)};
          } catch { /* The marker still says whether to load a game that cannot be shown. */ }
        }
        return {changed: body.marker !== changeMarker(this.parsed().revision, table)};
      }
      if (path === '/mute') {
        check(typeof body.muted === 'boolean', 'Choose a mute setting.');
        seat.muted = solo(table) || body.muted;
        await this.persist(table);
        return {};
      }
      if (path === '/view') {
        const text = this.view(table, index);
        if (updated) await this.persist(table);
        const version = versionOf(text);
        return version === body.base ? {version} : JSON.parse(text);
      }
      const state = this.state(table);
      if (path === '/preview') {
        check(!table.closed, 'This game was closed by the host.', 409);
        check(state.requestIds[index] && state.requestIds[index] === body.requestId,
          'This turn has changed. Refresh to continue.', 409);
        return rules().preview(state, index, body.actions);
      }
      if (path === '/move' || path === '/retry-computer') {
        check(!table.closed, 'This game was closed by the host.', 409);
        let next = state;
        let move;
        if (path === '/move') {
          check(state.requestIds[index] && state.requestIds[index] === body.requestId,
            'This turn has changed. Refresh to continue.', 409);
          move = {prior: state, seat};
          next = rules().play(state, index, body.action, required => {move.required = required;}, careful);
        } else {
          check(table.computerStatus === 'paused' &&
            body.marker === changeMarker(state.revision, table),
          'This turn has changed. Refresh to continue.', 409);
        }
        const result = await this.progress(table, next, {actor: name, move, careful});
        return JSON.parse(finished(table, index, result));
      }
      check(path === '/activity', 'Unknown route.', 404);
      if (!this.kept.log) this.build(table, []);
      const {log} = this.kept;
      if (updated) await this.persist(table);
      check(Number.isInteger(body.generation) && body.generation >= 1 && body.generation <= table.generation,
        'Unknown generation.');
      return new (rules().GameLogs)().getLogsForGameView(state.saved.players[index].id, {gameLog: log}, body.generation)
        .map(entry => historyEntry(entry, state.saved.players, state.saved.players[index].color)).reverse();
    }).finally(() => {
      if (this.kept && path !== '/summary') this.prepareSoon();
    });
  }
}
