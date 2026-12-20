import {messageText} from '../src/game.ts';

// Match LogMessageDataType in the pinned upstream build.
const PLAYER = 2,
  RESOURCE = 15,
  PRODUCTION = 16,
  CARD_RESOURCE = 17;
function resource(name) {
  return ['mc', 'megacredits'].includes(name) ? 'M€' : name.replaceAll('-', ' ');
}
export function activityEntry(item, players) {
  const data = item.data.map((d) => {
    if (d.type === PLAYER)
      return {...d, value: players.find((p) => p.color === d.value)?.name ?? d.value};
    if ([RESOURCE, PRODUCTION, CARD_RESOURCE].includes(d.type)) {
      return {...d, value: ' ' + resource(d.value) + (d.type === PRODUCTION ? ' production' : '')};
    }
    return d;
  });
  const text = messageText({message: item.message, data})
    .replace(/:i:tr:/g, ' TR')
    .replace(
      /:(r|p|cr):([\w-]+):/gi,
      (_, kind, name) => ' ' + resource(name) + (kind === 'p' ? ' production' : ''),
    )
    .replace(/\b1 project cards\b/g, '1 project card')
    .replace(/\s+/g, ' ')
    .trim();
  return {text, private: !!item.playerId, timestamp: item.timestamp};
}
