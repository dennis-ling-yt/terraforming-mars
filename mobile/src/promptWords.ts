import {inLog} from './computers.ts';
import {cardName, messageText, type PlayerView, type Prompt} from './game.ts';
import {turnAction} from './turnGuide.ts';

export const generic = new Set(['', 'save', 'confirm', 'ok', 'select', 'select card', 'choose', 'choose card']);
const countable = 'animal|asteroid|card|director|fighter|floater|microbe|plant|resource|step';
const one = new RegExp(`\\b1 (${countable})s\\b`, 'gi');
const noun = new RegExp(`^(${countable})s?$`, 'i');

function count(amount: string, name: string) {
  const n = amount === 'a' || amount === undefined ? 1 : Number(amount);
  const word = name === 'megacredits' ? 'M€' : noun.exec(name)?.[1].toLowerCase();
  return n + ' ' + (word === undefined ? name.toLowerCase() : word + (n === 1 || word === 'M€' ? '' : 's'));
}

function production(name: string) {
  return (name === 'megacredits' ? 'M€' : name.replace(/^plants$/, 'plant')) + ' production';
}

type Rule = [RegExp, string | ((...found: Array<string>) => string)];

// The engine's instructions and what the player does. Anything else keeps its full text.
const rules: Array<Rule> = [
  [/^Select card\(s\) to buy$|^Select initial cards to buy$|^Select how to pay for your project cards$/, 'Buy cards'],
  [/^Select up to (\d+) card\(s\) to buy$/, (_, n) => 'Buy ' + (n === '1' ? '' : 'up to ') + count(n, 'card')],
  [/^Select how to spend \d+ M€ for (\d+) cards$/, (_, n) => 'Buy ' + count(n, 'card')],
  [/^Select (\d+) card\(s\) to keep$/, (_, n) => 'Keep ' + count(n, 'card')],
  [/^Select (a card|two cards) to keep/, (_, n) => 'Keep ' + (n === 'a card' ? '1 card' : '2 cards')],
  [/^You can change your selection until all players have selected a card\.( Passing to )?/, (_, pass) =>
    'Change your pick until everyone has picked.' + (pass ? ' Pass the rest to ' : '')],
  [/^Select (corporation|CEO)$/, 'Choose a $1'],
  [/^Select 2 Prelude cards$/, 'Choose 2 Preludes'],
  [/^Select prelude card to play$/, 'Play a Prelude'],
  [/^Would you like to pay 12 M€ and one Director to play (.+)$/, 'Play $1 or discard it'],
  [/^Perform an action from a played card$/, 'Use card action'],
  [/^Select builder card to copy$/, 'Copy a building card'],

  [/^Select how to (?:pay|spend) (\d+) M€$/, 'Pay $1 M€'],
  [/^Select how to pay for milestone$/, 'Claim a milestone'],
  [/^Select how to pay for award$|^Select award to fund$/, 'Fund an award'],
  [/^Select how to pay for (.+?)(?: action)?$/, '$1'],
  [/^Fund (?!an award)(.+) award$/, 'Fund $1'],

  [/^Select (?:(a|\d+) )?card(?:s|\(s\))? to discard$/, (_, n) => 'Discard ' + count(n, 'card')],
  [/^Select between (\d+) and (\d+) cards to discard$/, 'Discard $1 to $2 cards'],
  [/^Select card to add (a|\d+) (.+)$/, (_, n, name) => 'Add ' + count(n, name) + ' to a card'],
  [/^Add (resource|microbe) to (?:card )?/, 'Add 1 $1 to '],
  // Only Virus removes several animals, and it takes what a smaller card has.
  [/^Select card to remove (\d\d|[2-9]) Animal\(s\)$/, 'Remove up to $1 animals from a card'],
  [/^Select card to remove (\d+) (.+?)\(s\)$/, (_, n, name) => 'Remove ' + count(n, name) + ' from a card'],
  [/^Select up to (\d+) cards to gain 1 resource each$/, 'Add 1 resource to each of up to $1 cards'],
  [/^Spend 1 science resource here to gain 1 resource on ANY CARD WITH A RESOURCE\.$/, 'Spend 1 science to add 1 resource to a card that has one'],
  [/^Spend 1 science resource here /, 'Spend 1 science '],
  [/^Select a standard resource to gain$/, 'Gain a standard resource'],
  [/^Select resource to gain$/, 'Choose a resource to gain'],
  [/^Select resource to discard$/, 'Discard 1 standard resource'],
  [/^Gain plant$/, 'Gain 1 plant'],
  [/^Select a resource to gain 1 unit of production$/, 'Choose which production to increase'],
  [/^Select amount of (.+) production to decrease$/, 'Decrease $1 production'],
  [/^Select amount of (.+) to spend$/, 'Spend $1'],
  [/^Select amount of (.+) to remove$/, 'Remove $1'],
  [/^Increase (megacredits|plants) production/, (_, name) => 'Increase ' + production(name)],

  [/^Choose (\d+) unit\(s\) of production to lose$/, 'Lose $1 production'],
  [/^Select player to decrease (.+) production by (\d+) step\(s\)$/, (_, name, n) => 'Choose who loses ' + n + ' ' + production(name)],
  [/^Select player to remove up to (\d+) (.+)$/, (_, n, name) => 'Remove up to ' + count(n, name)],
  [/^Select player to steal (up to )?(\d+) (.+) from$/, (_, most = '', n, name) => 'Steal ' + most + count(n, name)],
  [/^Select adjacent player to remove (\d+) M€ from$/, 'Remove $1 M€ from an adjacent player'],
  [/^Don't remove M€ from adjacent player$/, 'Don’t remove M€'],
  [/^Do not remove(?: resource)?$|^Skip removing plants$/, 'Skip removal'],

  [/^Convert (\d+) plants into greenery$/, 'Place greenery for $1 plants'],
  [/^Select space for claim$/, 'Claim a space'],
  [/^Select a space with a steel or titanium bonus( adjacent to one of your tiles)?$/, (_, beside) =>
    'Place a mining tile on steel or titanium' + (beside ? ' next to your tile' : '')],
  [/^Select either Tharsis Tholus, Ascraeus Mons, Pavonis Mons or Arsia Mons$/, 'Place Lava Flows on a volcano'],
  [/^Select place next to no other tile for city$/, 'Place city next to no other tile'],
  [/^Select space next to at least 2 other city tiles$/, 'Place city next to at least 2 other cities'],
  [/^Select space for special city tile$/, 'Place Capital'],
  [/^Select space adjacent to a city tile$/, 'Place Industrial Center next to a city'],
  [/^Select space next to greenery for special tile$/, 'Place Ecological Zone next to greenery'],
  [/^Select space reserved for ocean to place greenery tile$/, 'Place greenery on an ocean space'],
  [/^Select a land space to place an ocean tile$/, 'Place ocean on land'],
  [/^Add an ocean$/, 'Place ocean'],
  [/^Select space for (first|second) ocean$/, 'Place the $1 ocean'],
  [/^Select space for ocean from temperature increase$/, 'Place ocean for the temperature increase'],
  [/^Select space for (.+?)(?: tile)?$/, 'Place $1'],
  [/^Place any final greenery from plants$/, 'Place final greenery'],
  [/^Don't place a greenery$/, 'Don’t place greenery'],

  [/^Take first action of (.+) corporation$/, 'Take $1’s first action'],
  [/^Select action for World Government Terraforming$/, 'World Government Terraforming'],
  [/^Select (where to .+)$/, 'Choose $1'],
  [/^Select one option$/, 'Choose one'],
  [/^Select an option for (.+)$/, '$1'],
];

/** Says in plain words what an engine instruction asks for. The prompt itself keeps the engine's text. */
export function plainWords(text: string) {
  const known = text.trim();
  const rule = rules.find(([form]) => form.test(known));
  // The cast picks one overload. `replace` takes a function here too.
  const words = rule ? known.replace(rule[0], rule[1] as string) : known;
  return words.replace(/\b(\d+) ([^\d()]+)\(s\)/g, (_, n, name) => count(n, name))
    .replace(one, '1 $1').replace('ANY CARD', 'any card').replace(/ M€\.$/, ' M€');
}

// The engine records the award as yours before it asks for the payment, which doesn't name it.
function fundedNow({color, game, turnWindow}: PlayerView) {
  const mine = game.awards.filter(award => award.color === color);
  const latest = turnWindow?.incomplete ? undefined : turnWindow?.entries.findLast(entry => entry.text.includes(' funded '))?.text;
  const award = mine.length === 1 ? mine[0] : mine.find(({name}) => latest?.endsWith(' funded ' + name + ' award'));
  return award && 'Fund ' + award.name;
}

// The menu after the first action of a Fast mode turn.
function secondActionOrPass(view: PlayerView, menu: Prompt) {
  return view.game?.gameOptions?.fastModeOption === true && menu.title === 'Take your next action' &&
    view.thisPlayer?.actionsTakenThisRound === 1 && !!menu.options?.some(option => option && turnAction(menu, option) === 'pass');
}

export function promptTitle(prompt: Prompt, view?: PlayerView) {
  if (view && secondActionOrPass(view, prompt)) return 'Take your second action or pass';
  const title = cardName(messageText(prompt.title, view));
  // Mining tiles offer the bare name of each resource.
  if (prompt.type === 'option' && prompt.buttonLabel === 'OK' && /^(?:megacredits|steel|titanium|plants|energy|heat)$/.test(title)) return 'Increase ' + production(title) + ' 1 step';
  if (title === 'Select card(s) to buy' && prompt.cards?.length === 1) return 'Buy 1 card';

  // Lava Tube Settlement shares the title of Lava Flows.
  if (prompt.buttonLabel === 'Place city' && title.startsWith('Select either Tharsis Tholus')) return 'Place city on a volcano';
  return title === 'Select how to pay for award' && view && fundedNow(view) || plainWords(title);
}

/** Names the move on a button. The engine's defaults, such as “Save”, give way to the prompt's own words. */
export function promptLabel(prompt: Prompt, view?: PlayerView) {
  const label = prompt.buttonLabel?.trim() ?? '';
  if (label === 'Remove credits') return 'Remove M€';
  if (label === 'Remove resource(s)') return 'Remove';
  if (!generic.has(label.toLowerCase())) return label;
  if (prompt.type === 'player') return 'Choose';
  const title = promptTitle(prompt, view);

  // Where a tile may go is in the heading. The button only needs the tile.
  return (prompt.type === 'space' ? title.replace(/^(Place .+?) (?:on|next to|for) .+$/, '$1') : title) || 'Confirm';
}

/** Says a line of the log without the engine's marks. */
export function activityText(text: string) {
  return cardName(text).replace(inLog, '$1').replace(/\b((?:[Dd]rew|[Bb]ought|[Kk]ept|[Dd]iscarded) \d+) card\(s\)/g,
    (_, draw: string) => draw + (draw.endsWith(' 1') ? ' card' : ' cards'));
}
