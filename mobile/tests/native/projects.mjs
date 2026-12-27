// A second deterministic deal for the real Worker and two native players.
// Expected payments are specified separately from the mobile payment calculator.
import {resources} from '../../src/design.ts';
import {emptyPayment, messageText} from '../../src/game.ts';

export const projectTable = 'Orbital exchange';
const corporations = [['Helion'], ['CrediCor']];
const preludes = [['Supply Drop', 'Mohole'], ['Biofuels', 'Terraforming Deal']];
const projects = [['Asteroid', 'Space Elevator', 'Mine'], ['Hired Raiders', 'Release of Inert Gases']];

export function deal(saved, kind, hands) {
  const slots = saved.players.map(p => p['dealt' + kind + 'Cards']);
  const piles = [...slots, saved[kind.toLowerCase() + 'Deck'].drawPile];
  hands.forEach((hand, i) => hand.forEach((card, j) => {
    const source = piles.find(pile => pile.includes(card));
    if (!source) throw Error('Fixture card unavailable: ' + card);
    source[source.indexOf(card)] = slots[i][j];
    slots[i][j] = card;
  }));
}

export function dealProjects(saved) {
  deal(saved, 'Corporation', corporations);
  deal(saved, 'Prelude', preludes);
  deal(saved, 'Project', projects);
}

const card = (...cards) => ({type:'card', cards});
const opening = seat => ({type:'initialCards', responses:
  [corporations, preludes, projects].map(list => card(...list[seat]))});
const project = (name, megacredits, other = {}) => ({
  type:'projectCard', card:name, payment:{...emptyPayment(), megacredits, ...other},
});

const steps = [
  [0, opening(0)], [1, opening(1)],
  [0, card('Supply Drop')], [0, card('Mohole')],
  [1, card('Biofuels')], [1, card('Terraforming Deal')],
  [0, project('Asteroid', 9, {titanium:1, heat:2})],
  [0, {type:'option'}, 'Remove 2 plants from luna'],
  [0, project('Space Elevator', 21, {steel:1, titanium:1, heat:1})],
  [1, project('Hired Raiders', 1)],
  [1, {type:'option'}, 'Steal 2 steel from sol'],
  [1, project('Release of Inert Gases', 14)],
  [0, card('Space Elevator')],
];

function expectValues(actual, expected, step) {
  for (const [field, value] of Object.entries(expected)) {
    if (actual[field] !== value) throw Error(
      'Project step ' + step + ': expected ' + field + '=' + value + ', got ' + actual[field]);
  }
}

export function projectStep(views, revision) {
  const [sol, luna] = views.map(v => v.thisPlayer);
  // Check actual balances across handoffs, independently of the submitted JSON.
  if (revision === 6) {
    expectValues(sol, {megacredits:33, steel:8, titanium:3, heat:3, plants:3}, revision);
    expectValues(luna, {megacredits:51, plants:2}, revision);
  }
  if (revision === 8) {
    expectValues(sol, {megacredits:24, heat:1, titanium:4, plants:3, terraformRating:21}, revision);
    expectValues(luna, {plants:0}, revision);
    expectValues(views[0].game, {temperature:-28}, revision);
  }
  if (revision === 9) {
    expectValues(sol, {megacredits:3, steel:7, titanium:3, heat:0, titaniumProduction:1}, revision);
  }
  if (revision === 11) {
    expectValues(sol, {steel:5}, revision);
    expectValues(luna, {steel:2, megacredits:50}, revision);
  }
  if (revision === 12) {
    // Terraforming Deal pays 4 M€ on the two TR from Release of Inert Gases.
    expectValues(luna, {megacredits:40, terraformRating:22}, revision);
  }
  if (revision === steps.length) {
    expectValues(sol, {steel:4, megacredits:8, titanium:3, cardsInHandNbr:1}, revision);
    expectValues(luna, {steel:2, megacredits:40, plants:0, cardsInHandNbr:0}, revision);
    return {status:'projectsComplete'};
  }
  return plannedStep(views, revision, steps[revision]);
}

export function plannedStep(views, revision, [seat, choice, title]) {
  const view = views[seat];
  const prompt = view.waitingFor;
  if (!prompt || prompt.optional) throw Error('Wrong acting player at step ' + revision);
  const taps = [];
  const select = name => taps.push('select.' + name);
  let response = choice;
  if (choice.type === 'initialCards') {
    for (const c of choice.responses) {
      c.cards.forEach(select);
      taps.push('turn.submit');
    }
  } else {
    let preselected = false;
    if (prompt.type === 'or') {
      const index = prompt.options.findIndex(o => title ? messageText(o.title, view) === title :
        o.type === choice.type && o.cards?.some(c => !c.isDisabled && c.name === (choice.card ?? choice.cards[0])));
      if (index < 0) throw Error('Missing project choice at step ' + revision);
      const offer = prompt.options[index];
      preselected = offer.selectBlueCardAction && !offer.optional && offer.min === 1 && offer.max === 1 &&
        offer.cards.filter(c => !c.isDisabled).length === 1;
      taps.push('option.' + index);
      response = {type:'or', index, response:choice};
    }
    function choose(part) {
      if (part.type === 'card') part.cards.forEach(select);
      if (part.type === 'projectCard') select(part.card);
      if (part.type === 'space') taps.push('map.' + part.spaceId);
      if (part.type === 'resource') taps.push(resources[part.resource].label);
      if (part.type === 'and') part.responses.forEach(choose);
    }
    if (!preselected) choose(choice);
  }
  return {status:'turn', seat, type:prompt.type, taps, response};
}
