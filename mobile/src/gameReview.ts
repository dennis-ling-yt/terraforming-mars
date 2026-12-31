import {playerName} from './computers.ts';
import {boardKey, boardSeat, viewerSeat, type PlayerView, type PublicPlayer} from './game.ts';
import {finalRanking, scoreBreakdown, tiebreaks, visiblePoints} from './standings.ts';
import {limits} from './turnGuide.ts';

export type Series = {values: (number | undefined)[]; total: number | undefined};
const tracks = [
  {key: 'temperature', label: 'Temperature', low: -30, high: limits.temperature, unit: '°C'},
  {key: 'oxygen', label: 'Oxygen', low: 0, high: limits.oxygenLevel, unit: '%'},
  {key: 'oceans', label: 'Oceans', low: 0, high: limits.oceans, unit: ' / 9'},
] as const;

function samples(values: number[] | undefined, n: number, total: number | undefined) {
  if (total === undefined || !n || !Array.isArray(values) || values.length !== n) return [];
  const last = values[n - 1];

  // A contradictory endpoint makes the positional history unsafe to align.
  if (Number.isSafeInteger(last) && last !== total) return [];
  return Array.from(values, value => Number.isSafeInteger(value) ? value : undefined);
}

type Moment = {generation: number; text: string};

function duration(ms: number) {
  if (ms === 0) return {value: '0s', spoken: '0 seconds'};
  if (ms < 1000) return {value: '<1s', spoken: 'less than one second'};
  const units = [
    {count: Math.floor(ms / 86400000), unit: 'day'},
    {count: Math.floor(ms / 3600000) % 24, unit: 'hour'},
    {count: Math.floor(ms / 60000) % 60, unit: 'minute'},
    {count: Math.floor(ms / 1000) % 60, unit: 'second'},
  ];
  const first = units.findIndex(u => u.count > 0);
  const parts = units.slice(first, first + 2).filter(u => u.count > 0);
  return {
    value: parts.map(({count, unit}) => count + unit[0]).join(' '),
    spoken: parts.map(({count, unit}) => count + ' ' + unit + (count === 1 ? '' : 's')).join(' '),
  };
}

function responseValues({computer, responseSummary}: PlayerView['players'][number]) {
  if (computer || !responseSummary) return;
  const {elapsedMs, responses} = responseSummary;
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || !Number.isSafeInteger(responses) || responses < 0) return;
  return [duration(elapsedMs), {value: String(responses), spoken: responses + (responses === 1 ? ' response' : ' responses')}];
}

function leadChange(rows: (Series & {name: string})[], n: number): Moment | undefined {
  function leader(i: number) {
    let high = -Infinity;
    let first: typeof rows[number] | undefined;
    for (const row of rows) {
      const value = row.values[i];
      if (value === undefined) return;
      if (value === high) first = undefined;
      if (value > high) {
        first = row;
        high = value;
      }
    }
    return first;
  }
  let ahead = leader(n - 1);
  for (let i = n - 2; i >= 0; i--) {
    const previous = leader(i);
    if (ahead && previous && ahead !== previous) {
      const generation = i + 2;
      const timing = generation === n ? 'after final greenery' : 'including any projected awards';
      return {generation, text: ahead.name + ' took the lead with ' + ahead.values[i + 1] + ' VP to ' +
        previous.name + '’s ' + previous.values[i + 1] + ', ' + timing + '.'};
    }
    ahead = previous;
  }
}

export function review(view: PlayerView) {
  const {game} = view;
  if (game.phase !== 'end' || !viewerSeat(view) || view.players.length < 2) return;
  const n = Number.isSafeInteger(game.generation) && game.generation > 0 ? game.generation : 0;
  const standings = finalRanking(view).map((row, index) => {
    const {player} = row;
    const key = boardKey(player);
    const rowKey = boardSeat(view, key) ? key : String(index);
    const header = playerName(player.name);
    const same = (other: PublicPlayer) => playerName(other.name).toLowerCase() === header.toLowerCase();
    if (!view.players.some(other => other !== player && same(other))) return {...row, rowKey, header};
    return {...row, rowKey, header, player: {...player, name: header + ' (' + player.color + ')'}};
  });
  const rows = standings.map(({player, rank, shared, header, rowKey}) => {
    const {name, color} = player;
    const points = visiblePoints(view, player);
    const total = points?.total;
    return {rowKey, name: playerName(name), header, color, rank, shared, total,
      computer: player.computer, responseValues: responseValues(player),
      scores: points && scoreBreakdown(points), values: samples(player.victoryPointsByGeneration, n, total)};
  });
  const snapshots = game.globalsPerGeneration;
  const globals = tracks.map(track => {
    const {key, low, high} = track;
    const valid = (v: number) => Number.isSafeInteger(v) && v >= low && v <= high &&
      (key !== 'temperature' || v % 2 === 0) ? v : NaN;
    const total = valid(game[key === 'oxygen' ? 'oxygenLevel' : key]);
    const values = Array.isArray(snapshots) && snapshots.length === n ?
      snapshots.map(snapshot => valid(snapshot?.[key])) : [];
    return {...track, total, values: samples(values, n, total)};
  });
  const moments: Moment[] = [];
  if (n > 1 && rows.every(row => row.values.length)) {
    const lead = leadChange(rows, n);
    if (lead) moments.push(lead);
  }
  if (n > 1 && globals.every(g => g.values[n - 2] !== undefined && g.values[n - 1] === g.high)) {
    const remaining = globals.filter(g => g.values[n - 2] !== g.high);
    if (remaining.length === 1) {
      const {label, values, high, unit} = remaining[0];
      moments.push({generation: n, text: label + ' reached the last target, from ' + values[n - 2] + unit +
        ' to ' + high + unit + '.'});
    }
  }
  const hasHistory = [...rows, ...globals].some(g => g.values.some(v => v !== undefined));
  return {rows, globals, moments, hasHistory, n, notes: tiebreaks(standings)};
}

export type Review = NonNullable<ReturnType<typeof review>>;
