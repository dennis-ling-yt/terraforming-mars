import {StrongRandom} from '../../src/common/utils/Random.ts';
import {inplaceShuffle} from '../../src/server/utils/shuffle.ts';
import {messageText} from '../src/game.ts';

// Robinson Industries choices are stored by title and index in existing games.
export function choiceTitle(title) {
  return title?.message === 'Increase ${0} production 1 step' ? messageText(title) : title;
}

export function phonePrompt(prompt) {
  if (!prompt) return;
  prompt.title = choiceTitle(prompt.title);
  // Installed clients identify the paid Director preview by its original message key.
  if (prompt.title?.message === 'Would you like to pay 12 M€ and one Director to play ${0}') {
    prompt.title = {...prompt.title, message: 'Would you like pay 12 M€ and one Director to play ${0}'};
  }
  if (prompt.goal) prompt.buttonLabel = messageText(prompt.buttonLabel);
  prompt.options?.forEach(phonePrompt);
}

// Shuffle once before dealing. The lobby and creation retries use the original
// invitation order, while the game keeps these seats across generations.
export function seatOrder(invites, random = StrongRandom.newInstance()) {
  const seats = [...invites];
  inplaceShuffle(seats, random);
  return seats;
}

// Track the uninterrupted period in which one player owes a response.
// A follow-up payment within the same period does not need another alert.
export function needsAction(view) {
  return view.game.phase !== 'end' && Boolean(view.waitingFor && !view.waitingFor.optional);
}
/** @param {number | null} [alerted] Time the provider accepted the initial alert, in milliseconds. */
export function nextAlert(since, stage, now, reminderHours, alerted = null) {
  if (since == null || stage >= 2) return null;
  if (stage === 0) return 'turn';
  // A late first alert still warrants a full wait. An in-app follow-up or
  // pre-upgrade record has no provider acceptance time, so use the turn time.
  const start = alerted ?? since;
  if (reminderHours && now >= start + reminderHours * 3600000) return 'reminder';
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
          body: 'Open Terraformars to review your next decision.',
        },
        sound: 'default',
      },
      // expo-notifications on iOS maps the remote "body" dictionary to content.data.
      body: {table},
    },
  };
}
