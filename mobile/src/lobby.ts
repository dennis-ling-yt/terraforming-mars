import type {Home, Table} from './client.ts';
import {viewerSeat, type PlayerView} from './game.ts';
import {currentRankPack, decisionKey} from './turnDraft.ts';
import {draftPrompt} from './turnGuide.ts';

export const usernameHint = 'Use 3–20 characters. Letters A–Z, numbers and underscores only.';
export const passwordHint = 'Use 12–128 characters.';

export function usernameState(value: string, touched: boolean) {
  const name = value.trim();
  const disallowed = /[^a-z0-9_]/i.test(name) || name.length > 20;
  const valid = !disallowed && name.length >= 3;
  return {valid, error: !valid && (disallowed || touched)};
}

export function friendFields(fields: string[], account: string) {
  const trimmed = fields.map(value => value.trim().replace(/^@/, ''));
  return trimmed.map((value, index) => {
    // Validate the original ASCII input before case folding.
    const valid = /^[a-z0-9_]{3,20}$/i.test(value);
    const name = valid ? value.toLowerCase() : '';
    const duplicate = valid && trimmed.some((other, i) =>
      i !== index && /^[a-z0-9_]{3,20}$/i.test(other) && other.toLowerCase() === name);
    const issue = !valid ? usernameHint : name === account.toLowerCase() ? 'You’re already the host.'
      : duplicate ? 'Each seat needs a different account.' : '';
    return {name, issue};
  });
}

export function invitation(title: string, automatic = false) {
  return 'In Terraformars, open My games and accept “' + title + '”.' + (automatic ? '' : ' Refresh if you don’t see it.');
}

export function lobbyGroup(g: Table) {
  if (g.offline) return 'Unavailable';
  if (!g.joined) return 'Invitations';
  if (g.phase === 'end') return 'Finished';
  return g.turn ? 'Your move' : 'Waiting for players';
}

export function lobbySections(games: Table[], waiting = 0) {
  const labels = ['Your move', 'Invitations', 'Waiting for players', 'Unavailable', 'Finished'] as const;
  return labels.map(label => ({label, rows: games.filter(g => lobbyGroup(g) === label)}))
    .filter(section => section.rows.length || (section.label === 'Waiting for players' && waiting));
}

export function hasPendingInvitation(game: Table) {
  return !game.offline && game.names.some(player => !player.joined);
}

export function pendingPlayers(game: Table, name: string) {
  return !game.offline && game.host === name
    ? game.names.filter(n => !n.joined).map(n => '@' + n.name) : [];
}

export function canOfferAlerts(home: Home) {
  return home.beta && home.pushAvailable && !home.enabled &&
    home.games.some(g => g.joined && !g.solo && !g.offline && g.phase !== 'end');
}

export function attemptedMove(view: PlayerView, title: string) {
  const pack = view.waitingFor?.type === 'rankPack' ? view.waitingFor.index : undefined;
  return {pack, title, seat: view.color, player: view.thisPlayer.name, key: decisionKey(view),
    draft: !!draftPrompt(view), generation: view.game?.generation};
}

function stillPending(attempt: ReturnType<typeof attemptedMove>, next: PlayerView) {
  const prompt = next.waitingFor;
  if (attempt.pack !== undefined && prompt?.type === 'rankPack' && prompt.index === attempt.pack &&
    next.game.generation === attempt.generation) return true;
  return !!prompt && decisionKey(next) === attempt.key;
}

// The Drafted cards belong to the attempted pick's draft only within its generation.
export function draftChanged(attempt: ReturnType<typeof attemptedMove>, next: PlayerView) {
  return attempt.draft && attempt.generation === next.game.generation && !stillPending(attempt, next);
}

export function moveUpdate(attempt: ReturnType<typeof attemptedMove>, next: PlayerView, logTitle = 'Activity') {
  if (!viewerSeat(next) || attempt.seat !== next.color || attempt.player !== next.thisPlayer.name) return '';
  if (stillPending(attempt, next)) return '“' + attempt.title + '” is still pending. Review before retrying.';

  // Only a later pack, a completed draft or a later generation confirms a lost reply.
  if (attempt.pack !== undefined) {
    const prompt = next.waitingFor;
    const advanced = next.game.generation > attempt.generation || (next.game.generation === attempt.generation &&
      (prompt?.type === 'rankPack' ? currentRankPack(next) && (prompt.index ?? -1) > attempt.pack :
        next.game.phase !== 'drafting' || (!prompt && !next.requestId && next.thisPlayer.needsToDraft === false)));
    return advanced ? 'Pack ' + (attempt.pack + 1) + ' is locked.' : 'We couldn’t confirm your ranking.';
  }
  return attempt.draft ? 'We couldn’t confirm your draft pick.'
    : '“' + attempt.title + '” · The decision changed. Check ' + logTitle + '.';
}
