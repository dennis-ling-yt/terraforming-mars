export function localDate(timestamp: number, withTime = false, year = new Date().getFullYear()) {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === year ? undefined : 'numeric',
    ...(withTime && {hour: 'numeric', minute: '2-digit'}),
  });
}
