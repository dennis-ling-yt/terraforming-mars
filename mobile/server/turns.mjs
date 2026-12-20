// Track the uninterrupted period in which one player owes a response.
// A follow-up payment within the same period does not need another alert.
export function needsAction(view) {
  return view.game.phase !== 'end' && Boolean(view.waitingFor && !view.waitingFor.optional);
}
export function nextAlert(since, stage, now, reminderHours) {
  if (since == null || stage >= 2) return null;
  if (stage === 0) return 'turn';
  if (reminderHours && now >= since + reminderHours * 3600000) return 'reminder';
  return null;
}
export function quiet(now, zone) {
  const localHour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      hour: 'numeric',
    }).format(now),
  );
  return localHour >= 22 || localHour < 8;
}
export function payload(token, table, kind) {
  return {
    token,
    table,
    body: {
      aps: {
        alert: {
          title: kind === 'turn' ? 'Your turn' : 'Still your turn',
          body: 'Open Mars Table to review your next decision.',
        },
        sound: 'default',
      },
      // expo-notifications on iOS maps the remote "body" dictionary to content.data.
      body: {table},
    },
  };
}
