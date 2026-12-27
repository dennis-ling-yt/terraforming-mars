// A preview runs on a disposable restored game. It never enters the table's
// commit, notification or computer path. Existing clients keep sending a single
// normal reply. New clients can collect answers until the first real boundary.
import {CardResource} from '../../src/common/CardResource.ts';
import {CardName} from '../../src/common/cards/CardName.ts';
import {Tag} from '../../src/common/cards/Tag.ts';
import {Card} from '../../src/server/cards/Card.ts';
import {Server} from '../../src/server/models/ServerModel.ts';
import {isDirectorOffer} from '../src/decisions.ts';
import {phonePrompt} from '../server/turns.mjs';
import {explainPrompt} from './card-values.mjs';
import {projectPlacements} from './placements.mjs';
import {check} from './protocol.mjs';

const limit = 16;
const drawWarning = 'Revealing a card makes this move final.';
const projectChoices = [
  'decreaseAnyProduction', 'addResourcesToAnyCard', 'removeAnyPlants', 'or',
  'city', 'greenery', 'ocean', 'tile', 'global', 'standardResource',
];
const directDrawActions = new Set(['Board of Directors', 'Search For Life', 'Focused Organization']);
const followUps = new Set(['space', 'player', 'option', 'or', 'and', 'amount',
  'resource', 'resources', 'productionToLose', 'payment', 'card', 'projectCard']);

export function preludeChoice(player, input) {
  return input?.type === 'card' && input.cards === player.preludeCardsInHand;
}

export function turn(input) {
  return input?.type === 'or' && (input.title === 'Take your first action' || input.title === 'Take your next action');
}

// Player.playCard removes the project from hand and adds it to the tableau
// before firing tag effects. Include the incoming card without mutating either.
function triggersReview(player, card) {
  const {tableau, tags} = player;
  if (tableau.has(CardName.POINT_LUNA) && tags.cardTagCount(card, Tag.EARTH)) return true;
  const science = tags.cardTagCount(card, Tag.SCIENCE);
  if (science) {
    if ((card.name === CardName.MARS_UNIVERSITY || tableau.has(CardName.MARS_UNIVERSITY)) &&
        player.cardsInHand.some(other => other.name !== card.name)) return true;
    // The first science tag on an empty Conference adds a resource automatically.
    const conference = tableau.get(CardName.OLYMPUS_CONFERENCE);
    if (conference && (conference.resourceCount || science > 1)) return true;
  }
  if (!tags.cardTagCount(card, [Tag.ANIMAL, Tag.PLANT, Tag.MICROBE])) return false;
  const microbe = card.resourceType === CardResource.MICROBE;
  if (tableau.has(CardName.VIRAL_ENHANCERS) && (microbe || card.resourceType === CardResource.ANIMAL)) return true;
  return tableau.has(CardName.ECOTEC) && (microbe || player.getResourceCards(CardResource.MICROBE).length > 0);
}

function cardActions(player, input, model) {
  const activate = model.selectBlueCardAction;
  const prelude = input.type === 'card' && input.title === 'Select prelude card to play';
  const director = isDirectorOffer(model);
  if (!(activate || prelude || director || input.type === 'projectCard')) return;
  for (const item of model.cards) {
    if (item.isDisabled) continue;
    const card = input.cards.find(c => c.name === item.name);
    if (!card) continue;
    if (activate) {
      // Some actions (e.g. Focused Organization) prompt before drawing.
      const action = card.properties.action;
      if (action?.drawCard || directDrawActions.has(card.name)) item.commitWarning = drawWarning;
      const payment = action?.spend?.megacredits && (player.canUseHeatAsMegaCredits || player.canUseTitaniumAsMegacredits);
      if (card.name !== 'Board of Directors' && (!action || payment || action.removeResourcesFromAnyCard ||
          projectChoices.some(k => k in action))) item.stage = true;
      continue;
    }
    const behavior = card.behavior ?? {};
    if (behavior.drawCard || card.name === 'Nobel Prize') item.commitWarning = drawWarning;
    // Placement, production, prompted effects, custom behavior and triggered
    // choices all use the same resolver. Limit extra requests on plain cards.
    if (director || input.title === 'Standard projects' || card.play !== Card.prototype.play ||
        card.bespokePlay !== Card.prototype.bespokePlay || projectChoices.some(k => k in behavior) || triggersReview(player, card)) {
      item.stage = true;
    }
  }
}

function productionLoss(model) {
  const title = model?.title;
  if (model?.type === 'player' && title?.message === 'Select player to decrease ${0} production by ${1} step(s)') {
    model.productionLoss = {resource: title.data[0].value, amount: Number(title.data[1].value)};
  }
}

// Only decorate the current player's private prompt, never the checkpoint or
// card catalog. Draft/buy/discard and already committed turns stay independent.
export function describeSteps(player, model) {
  const input = player.getWaitingFor();
  if (!input || !model) return;
  productionLoss(model);
  if (turn(input)) {
    input.options.forEach((option, index) => cardActions(player, option, model.options[index]));
  } else {
    cardActions(player, input, model);
  }
}

function starter(player, action) {
  let model = Server.getWaitingFor(player, player.getWaitingFor());
  describeSteps(player, model);
  if (turn(model) && action.type === 'or') {
    model = model.options[action.index];
    action = action.response;
  }
  if (model?.type !== action.type || !model.cards) return false;
  const name = action.type === 'projectCard' ? action.card : action.cards?.length === 1 ? action.cards[0] : undefined;
  return model.cards.some(c => c.stage && c.name === name);
}

function projected(player) {
  const production = player.production;
  return {
    megacredits: player.megaCredits, steel: player.steel, titanium: player.titanium,
    plants: player.plants, energy: player.energy, heat: player.heat,
    megacreditProduction: production.megacredits, steelProduction: production.steel,
    titaniumProduction: production.titanium, plantProduction: production.plants,
    energyProduction: production.energy, heatProduction: production.heat,
    terraformRating: player.terraformRating,
  };
}

function asksForSpace(input) {
  return input.type === 'space' || input.options?.some(asksForSpace);
}

function knownPrompt(input, known) {
  return followUps.has(input.type) &&
    (!input.cards || input.cards.every(card => known.has(card.name))) &&
    (!input.options || input.options.every(child => knownPrompt(child, known)));
}

export function previewSteps(game, seatIndex, actions) {
  const actor = game.players[seatIndex];
  check(actor && actor === game.activePlayer && actor.getWaitingFor() && starter(actor, actions[0]),
    'Choose an available card to review.');
  const count = actor.actionsTakenThisGame;

  const known = new Set([...actor.cardsInHand, ...actor.preludeCardsInHand, ...(actor.getWaitingFor().cards ?? []),
    ...game.players.flatMap(p => p.tableau.asArray())].map(card => card.name));

  // All supported direct, filtered, bonus and trigger draws funnel through
  // Deck.draw. Stop *before* reading the top card or shuffling. A terminal
  // draw must be authorized with /move before the player can see its outcome.
  const reveal = new Error('Draw boundary');
  for (const deck of [game.projectDeck, game.preludeDeck, game.corporationDeck]) {
    deck.draw = () => { throw reveal; };
  }
  const beforeTiles = game.board.spaces.map(s => s.tile?.tileType);
  let result;
  for (const action of actions) {
    check(!result || result.prompt, 'A new choice requires a separate move.');
    try {
      actor.process(structuredClone(action));
    } catch (error) {
      if (error === reveal) {
        result = {boundary: 'draw'};
        continue;
      }
      check(false, 'The game rejected this choice. Review your selection and try again.');
    }
    const input = actor.getWaitingFor();
    // A normal second action or next Prelude starts a fresh move even when
    // it belongs to the same player as the previous one.
    if (actor.actionsTakenThisGame !== count || turn(input) ||
        preludeChoice(actor, input)) {
      result = {player: projected(actor)};
    } else if (!input || game.activePlayer !== actor ||
        game.players.some(p => p !== actor && p.getWaitingFor()) || !knownPrompt(input, known)) {
      result = {boundary: 'handoff'};
    } else {
      const prompt = Server.getWaitingFor(actor, input);
      phonePrompt(prompt);
      productionLoss(prompt);
      explainPrompt(actor, prompt);
      result = {prompt, player: projected(actor)};
      if (asksForSpace(input) && game.board.spaces.some((s, i) => s.tile?.tileType !== beforeTiles[i])) {
        // Project only the same public space fields displayed on Mars.
        result.spaces = Server.getGameModel(game).spaces.map(({id, a9, spaceType, bonus, color, tileType, highlight}) =>
          ({id, a9, spaceType, bonus, color, tileType, highlight}));
      }
    }
  }
  if (result.prompt) {
    if (actions.length === limit) return {boundary: 'handoff'};
    const placements = projectPlacements(actor, result.prompt);
    if (placements) result.placements = placements;
  }
  return result;
}

export function checkSteps(actions, isCommand) {
  check(Array.isArray(actions) && actions.length > 0 && actions.length <= limit &&
    actions.every(cmd => isCommand(cmd) && cmd.type !== 'staged'), 'Choose a valid sequence of actions.');
}
