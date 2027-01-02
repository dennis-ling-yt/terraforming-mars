// Only emit explicitly selected fields. In particular, never serialize the
// request, account, view, delivery job, provider response or exception.
function report(event, id, fields = {}) {
  const game = typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
    ? id : undefined;
  try {
    console.warn({service: 'mars-table', event, game, ...fields});
  } catch {
    // Logging must not change whether a move commits or a notification retries.
  }
}

export function checkProgress(table) {
  if (table.closed || table.phase === 'end' || !table.players.every(p => p.joined) || table.players.some(p => p.pending)) return;
  report('no_pending_decision', table.id, {
    generation: Number.isSafeInteger(table.generation) ? table.generation : undefined,
    seats: table.players.length,
  });
}

export function tableFailure(id, path, status) {
  if (status === 503) report('incompatible_save', id);
  else if (status >= 500) report(path === '/move' ? 'move_failed' : 'table_unavailable', id);
  else if (status === 400 && path === '/move') report('move_rejected', id);
}

export function deliveryFailure(id, kind, result, attempts, limit) {
  if (result === 'accepted') return;
  const event = result === 'remove' ? 'push_registration_removed' :
    result === 'retry' ? (attempts >= limit ? 'push_exhausted' : 'push_retry') : 'push_rejected';
  report(event, id, {kind: kind === 'reminder' ? 'reminder' : 'turn', attempt: attempts});
}

export function alarmFailure(id) {
  report('alarm_failed', id);
}

export function prepareFailed(id) {
  report('prepare_failed', id);
}

export function recordFailed(id) {
  report('record_failed', id);
}

export function computerPaused(id, prompt, version) {
  report('computer_turn_paused', id, {prompt, version});
}
