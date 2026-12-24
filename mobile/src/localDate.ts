export function localDate(timestamp: number, withTime = false) {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    ...(withTime && {hour: 'numeric', minute: '2-digit'}),
  });
}
