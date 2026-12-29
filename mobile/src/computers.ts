export const difficulties = {easy: 'Easy', normal: 'Normal', hard: 'Hard'} as const;
export type Difficulty = keyof typeof difficulties;
export const computerNames = ['Atlas', 'Vega', 'Nova', 'Orion'];
export function computerName(index: number, level: Difficulty) {
  return computerNames[index] + ' · ' + difficulties[level] + ' CPU';
}

// Stored names identify seats on retries. Only shorten them for display.
const generated = '(' + computerNames.join('|') + ') · (?:' + Object.values(difficulties).join('|') + ') CPU';
const seat = new RegExp('^' + generated + '$');
const inLog = new RegExp('\\b' + generated + '\\b', 'g');

export function playerName(name: string) {
  return typeof name === 'string' && name.trim() ? name.replace(seat, '$1') : 'Unknown player';
}

export function activityText(text: string) {
  return text.replace(inLog, '$1').replace(/\b((?:[Dd]rew|[Bb]ought|[Kk]ept|[Dd]iscarded) \d+) card\(s\)/g,
    (_, draw: string) => draw + (draw.endsWith(' 1') ? ' card' : ' cards'));
}
