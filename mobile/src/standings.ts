import {playerName} from './computers.ts';
import {boardKey, boardSeat, playerByColor, seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game.ts';

export function playerState(view: PlayerView, player: PublicPlayer) {
  const phase = view.game.phase;
  if (phase === 'end') {
    const points = visiblePoints(view, player);
    return points ? points.total + ' VP' : 'VP unavailable';
  }
  if (view.invitedNames?.includes(player.name)) return 'Invited';
  if (phase === 'research') return player.needsToResearch ? 'Choosing' : 'Ready';
  if (phase.includes('drafting')) return player.needsToDraft ? 'Drafting' : 'Ready';
  if (player.color && view.game.passedPlayers.includes(player.color)) {
    const passed = playerByColor(view.players, player.color);
    if (passed && passed.name === player.name) return 'Passed';
  }
  return player.isActive ? 'Active' : '';
}

export function waitingTitle(view: PlayerView) {
  if (view.invitedNames?.length) {
    const names = view.invitedNames;
    const last = names[names.length - 1];
    const invitees = names.length === 1 ? last
      : names.slice(0, -1).join(', ') + (names.length > 2 ? ', and ' : ' and ') + last;
    return 'Waiting for ' + invitees + ' to join';
  }
  const phase = view.game.phase;
  const rival = (player: PublicPlayer) => boardSeat(view, boardKey(player)) && !viewerSeat(view, player);
  if (phase === 'research' || phase.includes('drafting')) {
    const others = view.players.filter(p => rival(p) &&
      (phase === 'research' ? p.needsToResearch : p.needsToDraft));
    return others.length
      ? (phase === 'research' ? 'Choosing cards' : 'Drafting') + ' · ' + others.map(p => playerName(p.name)).join(', ')
      : phase === 'research' ? 'Research in progress' : 'Draft in progress';
  }
  if (phase === 'action' || phase === 'preludes') {
    // isActive identifies the turn owner. A card may be waiting for someone else.
    const active = view.players.filter(p => p.isActive);
    const [player] = active;
    if (active.length === 1 && rival(player) && playerState(view, player) === 'Active') return playerName(player.name) + '’s turn';
  }
  return 'Waiting for other players';
}

type Points = PublicPlayer['victoryPointsBreakdown'];
export function visiblePoints(view: PlayerView, player: PublicPlayer) {
  if (view.game.phase === 'end') {
    const points = player.victoryPointsBreakdown;
    return Number.isSafeInteger(points?.total) ? points : undefined;
  }
  const visibility = view.game.gameOptions.showVP;
  const own = player.color === view.color;
  if (visibility === 'all' || (visibility === 'yours' && own)) {
    return (own ? view.thisPlayer : player).victoryPointsBreakdown;
  }
}

export const categories = {
  terraformRating: 'Terraform rating',
  milestones: 'Milestones',
  awards: 'Awards',
  greenery: 'Greenery',
  city: 'Cities',
  victoryPoints: 'Cards',
};

export const scoreKeys = Object.keys(categories) as Array<keyof typeof categories>;

export function scoreBreakdown(points: Points) {
  const scores = scoreKeys.map(key => points[key]);
  if (scores.every(Number.isSafeInteger) && scores.reduce((a, b) => a + b, 0) === points.total) return scores;
}

export function sources(points: Points, category: keyof typeof categories) {
  let entries: {label: string; vp: number}[] = [];
  if (category === 'victoryPoints') {
    entries = points.detailsCards?.map(d => ({label: d.cardName, vp: d.victoryPoint})) ?? [];
  } else if (category === 'milestones' || category === 'awards') {
    const detail = category === 'milestones' ? points.detailsMilestones : points.detailsAwards;
    entries = detail?.map(d => ({
      label: d.message.replace(/\$\{(\d+)\}/g, (_, i) => d.messageArgs?.[Number(i)] ?? ''),
      vp: d.victoryPoint,
    })) ?? [];
  }
  if (entries.reduce((sum, entry) => sum + entry.vp, 0) !== points[category]) return [];
  return entries.filter(entry => entry.vp !== 0);
}

export function finalRanking(view: PlayerView) {
  if (view.game.phase !== 'end') return [];
  const incomplete = view.players.some(player => {
    const points = visiblePoints(view, player);
    if (!points) return true;
    return (!Number.isSafeInteger(player.megacredits) || player.megacredits < 0) &&
      view.players.some(other => other !== player && other.victoryPointsBreakdown?.total === points.total);
  });
  const compare = (a: PublicPlayer, b: PublicPlayer) =>
    b.victoryPointsBreakdown.total - a.victoryPointsBreakdown.total || b.megacredits - a.megacredits;
  const ordered = [...view.players].sort(incomplete ? (a, b) => seatNumber(a.color) - seatNumber(b.color) : compare);
  return ordered.map(player => {
    if (incomplete) return {player, rank: undefined, shared: false};
    const tied = ordered.filter(other => player === other || compare(player, other) === 0);
    const rank = ordered.indexOf(tied[0]) + 1;
    return {player, rank, shared: tied.length > 1};
  });
}

export function tiebreaks(standings: ReturnType<typeof finalRanking>) {
  if (standings.some(row => row.rank === undefined)) return [];
  const totals = new Set(standings.map(({player}) => player.victoryPointsBreakdown.total));
  const notes = [];
  for (const total of totals) {
    const tied = standings.filter(({player}) => player.victoryPointsBreakdown.total === total);
    if (tied.length < 2) continue;
    if (tied.length === 2 && tied[0].rank !== tied[1].rank) {
      const [first, second] = tied.map(row => row.player);
      notes.push(`${total} VP tie · ${playerName(first.name)} ranks ahead of ${playerName(second.name)}, ${first.megacredits} M€ to ${second.megacredits} M€.`);
      continue;
    }
    const cash = tied.map(({player}) => playerName(player.name) + ' ' + player.megacredits + ' M€').join(', ');
    const ranks = new Set(tied.map(row => row.rank));
    const explanation = [
      ranks.size > 1 && 'More M€ breaks the tie.',
      ranks.size < tied.length && 'Equal M€ shares the rank.',
    ].filter(Boolean).join(' ');
    notes.push(total + ' VP · ' + cash + '. ' + explanation);
  }
  return notes;
}
