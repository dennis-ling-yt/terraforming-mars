import {messageText} from '../src/game.ts';

const PLAYER = 2, CARD = 3, CARDS = 14, RESOURCE = 15, PRODUCTION = 16, CARD_RESOURCE = 17;
function resource(name) {
  return ['mc', 'megacredits'].includes(name) ? 'M€' : name.replaceAll('-', ' ');
}
function normalize(value) {
  return value.replace(/:i:tr:/g, ' TR')
    .replace(/:(r|p|cr):([\w-]+):/gi, (_, kind, name) => ' ' + resource(name) + (kind === 'p' ? ' production' : ''))
    .replace(/\b1 project cards\b/g, '1 project card')
    .replace(/\s+/g, ' ').trim();
}

// Only mark placeholders actually rendered for this viewer. Drop the decoration
// if the resulting runs do not reproduce the legacy text exactly.
export function activityEntry(item, players, symbols = false) {
  const data = item.data.map(d => {
    if (d.type === PLAYER) return {...d, value: players.find(p => p.color === d.value)?.name ?? d.value};
    if ([RESOURCE, PRODUCTION, CARD_RESOURCE].includes(d.type)) {
      return {...d, value: ' ' + resource(d.value) + (d.type === PRODUCTION ? ' production' : '')};
    }
    return d;
  });
  const text = normalize(messageText({message:item.message,data}));
  const result = {text,private:!!item.playerId,timestamp:item.timestamp};
  if (item.history && !item.playerId) result.history = item.history;
  if (text.includes('\u0000')) return result;
  const references = [];
  const tagged = data.map(({type,value},i) => {
    const mark = part => '\u0000' + (references.push(part)-1) + '\u0000';
    if (type === CARD && typeof value === 'string' && value) return {type,value:mark({text:value,card:value})};
    if (type === CARDS && Array.isArray(value) && value.every(v => typeof v === 'string' && v)) {
      return {type,value:value.map(card => mark({text:card,card}))};
    }
    if (symbols && (type === RESOURCE || type === PRODUCTION)) {
      const unit = item.data[i].value;
      return {type,value:' ' + mark({text:value.trim(),icon:unit === 'mc' ? 'megacredits' : unit})};
    }
    return {type,value};
  });
  const decorated = messageText({message:item.message,data:tagged}).replace(/:(r|p):([\w-]+):/gi, (_,kind,unit) => {
    const text = resource(unit) + (kind === 'p' ? ' production' : '');
    return ' \u0000' + (references.push({text,icon:unit === 'mc' ? 'megacredits' : unit})-1) + '\u0000';
  });
  if (!references.length) return result;
  const parts = normalize(decorated).split('\u0000').map((value,i) => i%2 ? references[Number(value)] : {text:value});
  if (parts.some(p => p?.card || p?.icon) && parts.every(Boolean) && parts.map(p => p.text).join('') === text) {
    result.parts = parts.filter(p => p.text);
  }
  return result;
}
