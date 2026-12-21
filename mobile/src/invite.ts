export function inviteWord(value: unknown): string {
  if (typeof value !== 'string') return '';
  const word = value.trim();
  return /^[a-zA-Z]{4,5}$/.test(word) ? word.toLowerCase() : '';
}

// Keep issued single-use invites working until the host switches to a word.
export function normalizeInvite(value: unknown): string {
  if (typeof value !== 'string') return '';
  const word = inviteWord(value);
  if (word) return word;
  const code = value.trim().replace(/[ -]/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(code) ? code : '';
}
