import {check, requireRanking} from './protocol.mjs';

const unavailable = 'This link is no longer available.';
export function setupOpenGames(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS game_options(game TEXT PRIMARY KEY, automatic INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS open_games(
      game TEXT PRIMARY KEY, host TEXT NOT NULL, created INTEGER NOT NULL, capacity INTEGER NOT NULL,
      state TEXT NOT NULL, digest TEXT UNIQUE, expires INTEGER, actor TEXT
    );
    CREATE TABLE IF NOT EXISTS claims(
      game TEXT NOT NULL, name TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(game,name)
    );
    CREATE TABLE IF NOT EXISTS confirmed_links(
      game TEXT NOT NULL, name TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(name,digest),
      FOREIGN KEY(game,name) REFERENCES claims(game,name) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS reserved_links(
      game TEXT NOT NULL, name TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(name,digest)
    );
    CREATE INDEX IF NOT EXISTS claimant ON claims(name,digest);
  `);
}

function participants(sql, id) {
  return sql
    .exec('SELECT name FROM claims WHERE game=? ORDER BY rowid', id)
    .toArray()
    .map(r => r.name);
}

// Players the host named who also confirmed through a link. They do not use an open seat.
function confirmed(sql, id) {
  return sql
    .exec('SELECT DISTINCT name FROM reserved_links WHERE game=?', id)
    .toArray()
    .map(r => r.name);
}

export function pendingGames(sql, name) {
  const rows = sql
    .exec(
      `SELECT o.*, c.payload FROM open_games o JOIN creations c USING(game)
    WHERE o.state IN ('open','frozen') AND (o.host=? OR EXISTS(
      SELECT 1 FROM claims WHERE game=o.game AND name=?) OR EXISTS(
      SELECT 1 FROM reserved_links WHERE game=o.game AND name=?)) ORDER BY o.created DESC`,
      name,
      name,
      name
    )
    .toArray();
  return rows.map(row => {
    const {names, computers, draft, fastMode} = JSON.parse(row.payload);
    const claimed = participants(sql, row.game);
    const host = row.host === name;
    return {
      id: row.game,
      host,
      createdAt: row.created,
      frozen: row.state === 'frozen',
      count: names.length + computers.length + row.capacity,
      open: row.capacity - claimed.length,
      ...(fastMode && {fastMode: true}),
      ...(host ? {names: [...names.slice(1), ...claimed], draft, expires: row.expires} : {}),
    };
  });
}

// There is no await between checking a seat and freezing the final roster.
export function updateRoster(sql, name, path, id, digest, expectedExpires, supportsStackRanking) {
  const claim = path === '/claim';
  const prior =
    claim &&
    sql
      .exec(
        `SELECT game FROM claims WHERE name=? AND digest=?
        UNION SELECT game FROM confirmed_links WHERE name=? AND digest=?
        UNION SELECT game FROM reserved_links WHERE name=? AND digest=?`,
        name,
        digest,
        name,
        digest,
        name,
        digest
      )
      .toArray()[0];
  if (claim)
    id =
      prior?.game ??
      sql.exec('SELECT game FROM open_games WHERE digest=? AND expires>?', digest, Date.now()).toArray()[0]?.game;
  check(typeof id === 'string', unavailable, 404);
  const row = sql
    .exec('SELECT o.*, c.payload FROM open_games o JOIN creations c USING(game) WHERE game=?', id)
    .toArray()[0];
  check(row && row.state !== 'cancelled', unavailable, 404);
  const host = row.host === name;
  const claims = participants(sql, id);
  const reserved = confirmed(sql, id);
  const members = [row.host, ...claims, ...reserved];
  const setup = JSON.parse(row.payload);
  const named = setup.names.includes(name);
  const result = {id};
  if (claim && !prior) {
    // A named player's seat outlasts the open ones, so the link still leads them to a started game.
    check(row.state === 'open' || named, unavailable, 404);
    if (setup.draft === 'stack') requireRanking(supportsStackRanking);
    if (named) {
      if (!host) {
        sql.exec('INSERT INTO reserved_links VALUES(?,?,?)', id, name, digest);
        if (!reserved.includes(name)) {
          reserved.push(name);
          members.push(name);
          result.members = members;
        }
      }
    } else if (claims.includes(name)) {
      sql.exec('INSERT INTO confirmed_links VALUES(?,?,?)', id, name, digest);
    } else {
      check(claims.length < row.capacity, unavailable, 404);
      sql.exec('INSERT INTO claims VALUES(?,?,?)', id, name, digest);
      members.push(name);
      result.members = members;
      claims.push(name);
      if (claims.length === row.capacity) {
        sql.exec("UPDATE open_games SET state='frozen',actor=? WHERE game=?", name, id);
        row.state = 'frozen';
        row.actor = name;
      }
    }
  } else if (path === '/finish-open' || prior) {
    check(members.includes(name), unavailable, 404);
    if (!prior) check(row.state !== 'open', 'Still waiting for players.', 409);
  } else {
    check(path === '/leave-open' ? !host && members.includes(name) : host, unavailable, 404);
    check(row.state === 'open', 'The game has started.', 409);
    result.members = members;
    if (path === '/leave-open') {
      sql.exec('DELETE FROM claims WHERE game=? AND name=?', id, name);
      sql.exec('DELETE FROM reserved_links WHERE game=? AND name=?', id, name);
    }
    if (path === '/cancel-open') sql.exec("UPDATE open_games SET state='cancelled',digest=NULL WHERE game=?", id);
    if (path === '/revoke') sql.exec('UPDATE open_games SET digest=NULL,expires=NULL WHERE game=?', id);
    if (path === '/link') {
      const now = Date.now();
      check(expectedExpires === undefined ? row.expires <= now : row.expires === expectedExpires,
        'The link changed. Check open seats before sharing.', 409);

      // A replacement must differ even if both requests arrive in the same millisecond.
      result.expires = Math.max(now + 86400000, (row.expires ?? 0) + 1);
      sql.exec('UPDATE open_games SET digest=?,expires=? WHERE game=?', digest, result.expires, id);
    }
  }
  if (row.state === 'frozen') {
    result.deal = {...setup, names: [...setup.names, ...claims], claims: [...claims, ...reserved], actor: row.actor};
  }
  return result;
}
