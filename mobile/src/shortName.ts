import {playerName} from './computers.ts';
import {seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game.ts';

export function shortName(view: PlayerView, player: PublicPlayer, maxChars: number) {
  if (viewerSeat(view, player)) return 'You';
  const limit = Math.max(3, Math.floor(maxChars));
  const letters = (seat: PublicPlayer) => Array.from(playerName(seat.name?.trim()).normalize());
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

  // Keep a common window that distinguishes every name with the same visible start, even before a shared suffix.
  // Three characters say more as letters alone when the dots leave too few to tell the names apart.
  const others = rivals.filter(other => other.length <= limit).map(other => other.join('').toLowerCase());
  for (const [tail, dots] of limit === 3 ? [[1, '…'], [2, '']] as const : [[2, '…']] as const) {
    const start = (value: string[]) => value.slice(0, limit - tail - dots.length).join('') + dots;
    const group = rivals.filter(other => other.length > limit && start(other).toLowerCase() === start(name).toLowerCase());
    const shortest = Math.min(...group.map(other => other.length));
    for (let skip = 0; skip <= shortest - limit; skip++) {
      const shown = (value: string[]) => start(value) + value.slice(-tail - skip, value.length - skip).join('');
      const taken = [...others, ...group.map(other => shown(other).toLowerCase())];
      if (new Set(taken).size === taken.length) return shown(name);
    }
  }
  return numbered();
}

// Letter widths of the semibold system font at its smallest size here, in multiples of the font size.
const widths = [[/[ijl| ]/, 0.28], [/[Ifrt.,']/, 0.42], [/[1“”-]/, 0.52], [/[sxz]/, 0.56], [/[ackvyJ_]/, 0.58], [/[eFL]/, 0.6],
  [/[bdghnopquEPST2357]/, 0.66], [/[ABKRVXYZ04689]/, 0.73], [/[CDGHNOQU]/, 0.78], [/w/, 0.82], [/[mM…]/, 0.92], [/[\u0000-\uffff]/, 1]] as const;

/* Estimates how wide a name can be, in multiples of its font size. */
export function nameWidth(name: string) {
  return Array.from(name).reduce((sum, letter) => sum + (widths.find(([letters]) => letters.test(letter))?.[1] ?? 1.5), 0);
}

/*
 * Names each player in at most `room` font sizes, so no letter that tells two players apart is cut off.
 *
 * Shortened names share one length, which keeps them different from each other.
 */
export function fitNames(view: PlayerView, room: number) {
  const names = view.players.map(player => shortName(view, player, Infinity));
  const long = view.players.filter((_, i) => nameWidth(names[i]) > room);
  let limit = Math.max(3, Math.min(Math.ceil(room / 0.28), Math.max(...names.map(name => Array.from(name).length))));
  while (limit > 3 && long.some(player => nameWidth(shortName(view, player, limit)) > room)) limit--;
  return view.players.map((player, i) => {
    const name = long.includes(player) ? shortName(view, player, limit) : names[i];
    return nameWidth(name) > room ? name.replace('…', '') : name;
  });
}
