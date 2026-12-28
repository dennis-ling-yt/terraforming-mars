import {playerName} from './computers.ts';
import {seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game.ts';

export function shortName(view: PlayerView, player: PublicPlayer, maxChars: number) {
  if (viewerSeat(view, player)) return 'You';
  const limit = Math.max(3, Math.floor(maxChars));
  const letters = (seat: PublicPlayer) => Array.from(playerName(seat.name?.trim() || 'Unknown player').normalize());
  const name = letters(player);
  const full = name.join('');
  const seat = seatNumber(player.color);
  const numbered = () => seat ? seat + ' ' + name.slice(0, limit - 2).join('') : full;
  const rivals = view.players.filter(p => !viewerSeat(view, p)).map(letters);
  if (full.toLowerCase() === 'you' && limit >= 12) return 'Player “' + full + '”';
  if (full.toLowerCase() === 'you' || rivals.filter(other => other.join('') === full).length > 1) return numbered();
  if (name.length <= limit) return full;
  const prefix = (value: string[]) => value.slice(0, limit - 1).join('');
  const same = rivals.filter(other => other.length > limit && prefix(other).toLowerCase() === prefix(name).toLowerCase());
  if (same.length < 2) return prefix(name) + '…';

  // Keep a common window that distinguishes the whole group, even before a shared suffix.
  const tail = Math.min(2, limit - 2);
  const shortest = Math.min(...same.map(other => other.length));
  for (let skip = 0; skip <= shortest - limit; skip++) {
    const segment = (value: string[]) => value.slice(-tail - skip, value.length - skip).join('');
    if (new Set(same.map(segment)).size === same.length) {
      return name.slice(0, limit - tail - 1).join('') + '…' + segment(name);
    }
  }
  return numbered();
}
