// One record per pending seat. A new decision replaces all older delivery state.
// The pilot simulates delivery. The beta waits for an Apple receipt before starting reminders.
/**
 * @typedef {{name: string, requestId: string | null, joined: boolean, muted: boolean,
 *   enabled: boolean, reminder: 0 | 12 | 24 | 48, sleep: boolean, zone: string,
 *   suppressInitial?: boolean, awaitScreen?: boolean}} Seat
 * @typedef {{name: string, requestId: string, notifiedAt: number | null, reminded: boolean,
 *   unseen?: boolean, retryAt?: number | null}} Job
 * @typedef {{name: string, kind: 'turn' | 'reminder', at: number}} SimulatedAlert
 */
const hour = 3600000;

// An open app confirms the screen after its own move at once. Allow for a slow connection.
const screenWait = 30000;

// Find the end of local quiet hours in UTC. A fixed delay until 8 am would
// be wrong on nights when clocks change. Nothing runs while the table sleeps.
function allowedAt(time, seat) {
  if (!seat.sleep) return time;
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: seat.zone,
    hourCycle: 'h23',
    hour: 'numeric',
  });
  function quiet(at) {
    const h = Number(clock.format(at));
    return h >= 22 || h < 8;
  }
  if (!quiet(time)) return time;
  let high = time + hour;
  while (quiet(high)) high += hour;
  let low = high - hour;
  while (high - low > 1) {
    const mid = low + Math.floor((high - low) / 2);
    if (quiet(mid)) low = mid;
    else high = mid;
  }
  return high;
}

/**
 * Reconcile a full table snapshot on a state change or alarm. Times are epoch
 * milliseconds. The same pending decision must keep its ID across restarts.
 * @param {Job[] | null} previous
 * @param {Seat[]} seats
 * @param {number} now
 * @param {boolean} [live]
 * @returns {{jobs: Job[], due: number | null, sent: SimulatedAlert[]}}
 */
export function reconcile(previous, seats, now, live = false) {
  const jobs = [];
  const sent = [];
  let due = null;
  for (const seat of seats) {
    const {name, requestId, reminder} = seat;
    if (!seat.joined || !requestId) continue;
    const prior = previous?.find((j) => j.name === name && j.requestId === requestId);
    const job = prior ? {...prior} : {name, requestId, notifiedAt: null, reminded: false};
    jobs.push(job);

    // A decision shown directly to the acting player starts its own reminder
    // clock. Repeated snapshots must not postpone that reminder.
    if (seat.suppressInitial && job.notifiedAt === null) job.notifiedAt = now;
    // The acting player may have left before their next decision arrived.
    // Alert them unless their app confirms that it is on screen.
    if (seat.awaitScreen && !prior) {
      job.unseen = true;
      job.retryAt = now + screenWait;
    }
    if (!seat.enabled || seat.muted || job.reminded) continue;
    if (live) {
      const kind = job.notifiedAt === null ? 'turn' : 'reminder';
      if (kind === 'reminder' && !reminder) continue;
      if (job.stoppedVersion === seat.version) continue;
      const earliest = kind === 'turn' ? now : job.notifiedAt + reminder * hour;
      const next = allowedAt(Math.max(now, earliest, job.retryAt ?? 0), seat);
      due = Math.min(due ?? next, next);
      if (next <= now) sent.push({name, kind, at: now, requestId, version: seat.version});
      continue;
    }
    if (job.notifiedAt === null) {
      const first = allowedAt(now, seat);
      if (first > now) {
        due = Math.min(due ?? first, first);
        continue;
      }
      sent.push({name, kind: 'turn', at: now});
      job.notifiedAt = now;
    }
    if (!reminder) continue;
    // A late alarm must recheck quiet hours. Measure the wait from the actual
    // simulated delivery, even if a previous alarm was delayed for days.
    const followup = allowedAt(Math.max(now, job.notifiedAt + reminder * hour), seat);
    if (followup > now) {
      due = Math.min(due ?? followup, followup);
    } else {
      sent.push({name, kind: 'reminder', at: now});
      job.reminded = true;
    }
  }
  return {jobs, due, sent};
}
