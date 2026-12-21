// The native and month-long tests use the same opening hands and next Prelude.
import {emptyPayment} from '../../src/game.ts';
import {deal, plannedStep} from './projects.mjs';

export const directorsTable = 'Directors';
const corporations = [['CrediCor'], ['Helion']];
const preludes = [['Focused Organization', 'Recession'], ['Board of Directors', 'Mohole']];
const projects = [['Arctic Algae', 'Protected Habitats'], ['Asteroid']];

export function dealDirectors(saved) {
  deal(saved, 'Corporation', corporations);
  deal(saved, 'Project', projects);
  deal(saved, 'Prelude', [[...preludes[0], 'Great Aquifer'], preludes[1]]);
  // Swap the unchosen third slot with the top of the deck to guarantee
  // the next draw without creating a second copy of Great Aquifer.
  const cards = saved.players[0].dealtPreludeCards;
  const pile = saved.preludeDeck.drawPile;
  [cards[2], pile[pile.length - 1]] = [pile.at(-1), cards[2]];
}

const card = (...cards) => ({type: 'card', cards});
const opening = seat => ({type: 'initialCards', responses:
  [corporations, preludes, projects].map(list => card(...list[seat]))});
const project = (card, megacredits) => ({type: 'projectCard', card, payment: {...emptyPayment(), megacredits}});
const resource = resource => ({type: 'resource', resource});
const steps = [
  [0, opening(0)], [1, opening(1)],
  [0, card('Focused Organization')], [0, resource('steel')], [0, card('Recession')],
  [1, card('Board of Directors')], [1, card('Mohole')],
  [0, project('Arctic Algae', 12)], [0, project('Protected Habitats', 5)],
  [1, project('Asteroid', 14)], [1, card('Board of Directors')], [1, card('Great Aquifer')],
  [1, {type: 'payment', payment: {...emptyPayment(), megacredits: 9, heat: 3}}],
  [1, {type: 'space', spaceId: '04'}], [1, {type: 'space', spaceId: '06'}],
  [0, card('Focused Organization')],
  [0, view => {
    if (view.cardsInHand.length !== 1) throw Error('Expected one card to exchange');
    return {type: 'and', responses: [resource('steel'), card(view.cardsInHand[0].name)]};
  }],
  [0, resource('titanium')],
];

export function directorStep(views, revision) {
  const [host, guest] = views.map(v => v.thisPlayer);
  if (revision === steps.length) {
    const board = guest.tableau.find(c => c.name === 'Board of Directors');
    if (host.plants !== 5 || host.steel !== 0 || host.titanium !== 1 || host.cardsInHandNbr !== 1 ||
        guest.megacredits !== 11 || guest.heat !== 0 || guest.steel !== 2 || guest.terraformRating !== 23 ||
        board?.resources !== 3 || views[0].game.oceans !== 2 || !views[0].waitingFor || views[1].waitingFor)
      throw Error('Incorrect balances or handoff after Board of Directors');
    return {status: 'directorsComplete'};
  }
  const [seat, choice] = steps[revision];
  const action = typeof choice === 'function' ? choice(views[seat]) : choice;
  return plannedStep(views, revision, [seat, action]);
}
