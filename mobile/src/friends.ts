import {playerName} from './computers.ts';
import type {Home, Table} from './client.ts';
import {friendFields, hasPendingInvitation, lobbySections} from './lobby.ts';
import {localDate} from './localDate.ts';

export function savedFriends(value: string | null, self: string): string[] {
  const names: unknown = JSON.parse(value ?? '[]');
  if (
    !Array.isArray(names) ||
    !names.every(n => typeof n === 'string') ||
    friendFields(names, self).some(({name, issue}, i) => issue || name !== names[i])
  ) {
    throw Error('Could not read saved friends.');
  }
  if (JSON.stringify(names).length >= 1800) throw Error('Friends list full. Remove a friend or invite by username.');
  return names;
}

function opponents(game: Table, self: string) {
  if (game.offline || !game.joined || !game.names.some(p => p.name === self && p.joined)) return [];
  return game.names.filter(p => !p.computer && p.joined && !friendFields([p.name], self)[0].issue).map(p => p.name);
}

export function frequentFriends(games: Table[], self: string, saved?: string[]) {
  const count = new Map<string, number>();
  for (const game of new Map(games.map(g => [g.id, g])).values()) {
    for (const n of opponents(game, self)) count.set(n, (count.get(n) ?? 0) + 1);
  }
  return [...(saved ?? count.keys())].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || a.localeCompare(b));
}

export function rematch(game: Table, self: string) {
  if (
    game.phase !== 'end' ||
    game.closed ||
    game.offline ||
    !game.joined ||
    game.names.some(n => !n.joined) ||
    !game.names.some(n => n.name === self)
  )
    return;
  return {friends: opponents(game, self), computers: game.names.flatMap(n => (n.computer ? [n.computer] : []))};
}

export function gameLabel(game: Table, self: string) {
  if (!game.automatic || game.offline || !game.createdAt || !Number.isFinite(new Date(game.createdAt).getTime()))
    return game.title;
  return opponentNames(game, self) || game.title;
}

export function gameSections(home: Home) {
  return lobbySections(home.games, home.pending?.length).map(({label, rows}) => {
    const labels = rows.map(game => {
      const generated = game.automatic ?? ((!home.automaticTitles || game.offline) && /^Mars [0-9A-F]{6}$/.test(game.title));
      const name = generated ? opponentNames(game, home.name) || 'Game' : game.title;
      const date = generated && game.createdAt && Number.isFinite(new Date(game.createdAt).getTime())
        ? localDate(game.createdAt, true) : '';
      const invite = generated && hasPendingInvitation(game) ? game.title : '';
      return {game, name, date, generated, invite};
    });
    const games = labels.map((row, index) => {
      const duplicate = labels.some(other => other !== row && other.name === row.name && other.date === row.date);
      const position = duplicate ? 'game ' + (index + 1) + ' of ' + rows.length : '';
      const title = [row.name, row.date, position].filter(Boolean).join(', ');
      return {...row, position, title, section: label};
    });
    return {label, rows: games};
  });
}

/* Lists the games a player can mute, each named by its players and when it started.

A game with its own title has no start date, so its players take that line. */
export function muteRows(home: Home) {
  const rows = gameSections(home).flatMap(section => section.rows).filter(({game}) => game.joined && !game.solo && !game.closed)
    .map(row => ({...row, players: row.name.split(', ').sort().join(), day: row.date && localDate(row.game.createdAt ?? 0)}));
  return rows.map(row => {
    const others = rows.filter(other => other !== row && other.players === row.players);
    const date = others.some(other => other.day === row.day) ? row.date : row.day;

    const named = row.generated ? '' : opponentNames(row.game, home.name);

    // Games dealt in the same minute need what sets them apart in My games.
    const facts = [date && 'started ' + date, named, row.position, others.some(other => other.title === row.title) && row.section]
      .filter(Boolean).join(', ');
    const detail = named ? facts : facts.charAt(0).toUpperCase() + facts.slice(1);
    const spoken = 'Mute ' + (row.generated && row.game.names.length > 1 ? 'the game with ' : '') + row.name;
    return {game: row.game, name: row.name, detail, label: [spoken, facts].filter(Boolean).join(named ? ' with ' : ', ')};
  });
}

function opponentNames(game: Table, self: string) {
  return game.names.filter(n => n.name !== self).map(n => n.computer ? playerName(n.name) : n.name).join(', ');
}

export function readLink(input: string, endpoint: string) {
  const prefix = endpoint + '/join#';
  const token = input.slice(prefix.length);
  if (input.startsWith(prefix) && /^[0-9a-f]{64}$/.test(token)) return token;
}

export function canRetryCreation(body: {requestId: string} | undefined, hosted: boolean) {
  return hosted && !!body?.requestId;
}
