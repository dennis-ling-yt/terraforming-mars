// Choose standard projects and pass when the player cannot afford another.
// Both the local engine and Worker tests submit through the mobile encoder.
import {messageText} from '../src/game.ts';

export function selection(v, p) {
  const title = messageText(p.title);
  switch (p.type) {
    case 'initialCards':
      return {
        children: {
          0: {cards: [p.options[0].cards[0].name]},
          1: {cards: p.options[1].cards.slice(0, 2).map((c) => c.name)},
          2: {cards: []},
        },
      };
    case 'space':
      return {value: p.spaces[0]};
    case 'card':
      return {
        cards: p.cards
          .filter((c) => !c.isDisabled)
          .slice(0, p.min)
          .map((c) => c.name),
      };
    case 'option':
    case 'payment':
      return {};
    case 'and':
      return {children: p.options.map((q) => selection(v, q))};
    case 'or': {
      const pick = (index) => ({index, children: {[index]: selection(v, p.options[index])}});
      const projects = p.options.findIndex((q) => messageText(q.title) === 'Standard projects');
      if (projects >= 0 && standard(v, p.options[projects])) return pick(projects);
      const pass = p.options.findIndex((q) =>
        /Pass for this generation|Done|Finish placing|Skip/.test(messageText(q.title)),
      );
      if (pass >= 0) return pick(pass);
      const space = p.options.findIndex((q) => q.type === 'space');
      if (space >= 0) return pick(space);
      throw Error('Unplanned choice: ' + p.options.map((q) => messageText(q.title)).join(' / '));
    }
    case 'projectCard':
      return {cards: [standard(v, p)]};
    default:
      throw Error('Unplanned prompt: ' + p.type + ' ' + title);
  }
}
function standard(v, p) {
  const g = v.game;
  const order = [
    g.oceans < 9 ? 'Aquifer' : null,
    g.temperature < 8 ? 'Asteroid:SP' : null,
    g.oxygenLevel < 14 ? 'Greenery' : null,
  ];
  return order.find((name) =>
    p.cards.some(
      (c) => c.name === name && !c.isDisabled && c.calculatedCost <= v.thisPlayer.megacredits,
    ),
  );
}
