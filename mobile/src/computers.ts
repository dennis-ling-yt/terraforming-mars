export const difficulties = {easy: 'Easy', normal: 'Normal', hard: 'Hard'} as const;
export type Difficulty = keyof typeof difficulties;
export const computerNames = ['Atlas', 'Vega', 'Nova', 'Orion'];
export function computerName(index: number, level: Difficulty) {
  return computerNames[index] + ' · ' + difficulties[level] + ' CPU';
}

// Stored names identify seats on retries. Only shorten them for display.
const generated = '(' + computerNames.join('|') + ') · (?:' + Object.values(difficulties).join('|') + ') CPU';
const seat = new RegExp('^' + generated + '$');
export const inLog = new RegExp('\\b' + generated + '\\b', 'g');

// Quotes the name of a player called "you", which the app says to its own player.
export const otherName = (name: string) => name.trim().toLowerCase() === 'you' ? `Player “${name}”` : name;

// Names the players for the one at `viewer`, who is always "You".
export const addressed = (names: Record<string, string>, viewer?: string) =>
  Object.fromEntries(Object.entries(names).map(([color, name]) => [color, color === viewer ? 'You' : otherName(name)]));

export function playerName(name: string) {
  return typeof name === 'string' && name.trim() ? name.replace(seat, '$1') : 'Unknown player';
}
