export const difficulties = {easy: 'Easy', normal: 'Normal', hard: 'Hard'} as const;
export type Difficulty = keyof typeof difficulties;
export const computerNames = ['Atlas', 'Vega', 'Nova', 'Orion'];
export function computerName(index: number, level: Difficulty) {
  return computerNames[index] + ' · ' + difficulties[level] + ' CPU';
}
