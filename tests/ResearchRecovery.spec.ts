import {expect} from 'chai';
import {Phase} from '../src/common/Phase';
import {Payment} from '../src/common/inputs/Payment';
import {cast, toName} from '../src/common/utils/utils';
import {Game} from '../src/server/Game';
import {IGame} from '../src/server/IGame';
import {IPlayer} from '../src/server/IPlayer';
import {OrOptions} from '../src/server/inputs/OrOptions';
import {SelectCard} from '../src/server/inputs/SelectCard';
import {SelectPayment} from '../src/server/inputs/SelectPayment';
import {testGame} from './TestGame';
import {InMemoryDatabase} from './testing/InMemoryDatabase';
import {restoreTestDatabase, setTestDatabase} from './testing/setup';

function offer(player: IPlayer) {
  return cast(player.getWaitingFor(), SelectCard).cards.map(toName);
}

function finishGeneration(game: IGame) {
  // Skip the first action phase without leaving any unconsumed action prompts.
  for (const player of game.players) {
    game.playerHasPassed(player);
  }
  game.playerIsFinishedTakingActions();
  expect(game.generation).eq(2);
}

describe('Research recovery', () => {
  let db: InMemoryDatabase;

  beforeEach(() => {
    db = new InMemoryDatabase();
    setTestDatabase(db);
  });
  afterEach(restoreTestDatabase);

  async function restart(game: IGame) {
    // Read the last real checkpoint. Taking a fresh snapshot here would hide a missing save.
    const saved = await db.getGame(game.id);
    const restored = Game.deserialize(JSON.parse(JSON.stringify(saved)));
    expect(restored.lastSaveId).eq(game.lastSaveId);
    expect(restored.latestSave).is.undefined;
    return restored;
  }

  for (const draftVariant of [false, true]) {
    it('keeps the purchase and the other player’s original offer, draftVariant=' + draftVariant, async () => {
      const [game, buyer, other] = testGame(2, {draftVariant, expansions: {prelude: true, prelude2: true}});
      finishGeneration(game);
      if (draftVariant) {
        for (let round = 1; round <= 3; round++) {
          buyer.process({type: 'card', cards: [offer(buyer)[0]]});
          other.process({type: 'card', cards: [offer(other)[0]]});
        }
      }

      expect(game.phase).eq(Phase.RESEARCH);
      const chosen = offer(buyer).slice(0, 2);
      const nextOffer = offer(other);
      const before = buyer.megaCredits;
      buyer.process({type: 'card', cards: chosen});
      expect(game.hasResearched(buyer)).is.true;
      const deck = game.projectDeck.serialize();

      const restored = await restart(game);
      const [done, pending] = restored.players;
      expect(restored.hasResearched(done)).is.true;
      expect(done.getWaitingFor()).is.undefined;
      expect(done.cardsInHand.map(toName)).deep.eq(chosen);
      expect(done.megaCredits).eq(before - 2 * buyer.cardCost);
      expect(offer(pending)).deep.eq(nextOffer);
      expect(restored.projectDeck.serialize()).deep.eq(deck);

      pending.process({type: 'card', cards: []});
      expect(restored.phase).eq(Phase.ACTION);
      expect(done.megaCredits).eq(before - 2 * buyer.cardCost);
      expect(restored.projectDeck.discardPile.map(toName).slice(-4)).deep.eq(nextOffer);
    });
  }

  it('keeps a zero-card choice across multiple restarts', async () => {
    const [game, first] = testGame(3, {draftVariant: false});
    finishGeneration(game);
    first.process({type: 'card', cards: []});
    const restored = await restart(game);
    expect(restored.players[0].getWaitingFor()).is.undefined;
    restored.players[1].process({type: 'card', cards: []});
    const again = await restart(restored);
    expect(again.players.map((p) => again.hasResearched(p))).deep.eq([true, true, false]);
    expect(again.projectDeck.discardPile).has.length(8);
    again.players[2].process({type: 'card', cards: []});
    expect(again.phase).eq(Phase.ACTION);
  });

  it('does not redeal an empty offer from cards another player just discarded', async () => {
    const [game, first, other] = testGame(2, {draftVariant: false});
    game.projectDeck.drawPile.length = 4;
    finishGeneration(game);
    expect(offer(first)).has.length(4);
    expect(offer(other)).is.empty;
    first.process({type: 'card', cards: []});
    const restored = await restart(game);
    expect(offer(restored.players[1])).is.empty;
    expect(restored.projectDeck.discardPile).has.length(4);
  });

  it('loads a legacy research checkpoint saved before dealing', () => {
    const [game] = testGame(2, {draftVariant: false});
    game.generation = 2;
    game.phase = Phase.RESEARCH;
    const deck = game.projectDeck.drawPile.map(toName);
    const restored = Game.deserialize(JSON.parse(JSON.stringify(game.serialize())));
    expect(offer(restored.players[0])).deep.eq(deck.slice(0, 4));
    expect(offer(restored.players[1])).deep.eq(deck.slice(4, 8));
    expect(restored.projectDeck.drawPile.map(toName)).deep.eq(deck.slice(8));
  });

  it('keeps a replaced offer without allowing a second replacement', async () => {
    const [game, player] = testGame(2, {draftVariant: false, expansions: {underworld: true}});
    player.underworldData.corruption = 2;
    finishGeneration(game);
    const options = cast(player.getWaitingFor(), OrOptions);
    const discards = cast(options.options[1], SelectCard).cards.slice(0, 2).map(toName);
    player.process({type: 'or', index: 1, response: {type: 'card', cards: discards}});
    const restored = await restart(game);
    expect(restored.players[0].underworldData.corruption).eq(1);
    expect(offer(restored.players[0])).deep.eq(offer(player));
    expect(restored.projectDeck.discardPile.map(toName)).deep.eq(discards);
  });

  it('preserves pending Helion payment and charges exactly once', async () => {
    const [game, buyer] = testGame(2, {draftVariant: false});
    buyer.canUseHeatAsMegaCredits = true;
    buyer.heat = 5;
    finishGeneration(game);
    const chosen = offer(buyer).slice(0, 1);
    const before = buyer.heat;
    buyer.process({type: 'card', cards: chosen});
    expect(buyer.getWaitingFor()?.type).eq('payment');
    const restored = await restart(game);
    const [payer, other] = restored.players;
    expect(cast(payer.getWaitingFor(), SelectPayment).amount).eq(3);
    expect(payer.heat).eq(before);
    expect(payer.cardsInHand).is.empty;
    other.process({type: 'card', cards: []});
    const again = await restart(restored);
    again.players[0].process({type: 'payment', payment: Payment.of({heat: 3})});
    expect(again.phase).eq(Phase.ACTION);
    expect(again.players[0].heat).eq(before - 3);
    expect(again.players[0].cardsInHand.map(toName)).deep.eq(chosen);
  });

  it('keeps a draft pick and optional repick while another player is still choosing', async () => {
    const [game, first, other] = testGame(2, {draftVariant: true});
    finishGeneration(game);
    const cards = offer(first);
    const otherCards = offer(other);
    first.process({type: 'card', cards: [cards[0]]});
    const restored = await restart(game);
    const [picked, pending] = restored.players;
    expect(picked.draftedCards.map(toName)).deep.eq([cards[0]]);
    expect(picked.getWaitingFor()?.optional).is.true;
    expect(offer(pending)).deep.eq(otherCards);
    picked.process({type: 'card', cards: [cards[2]]});

    const again = await restart(restored);
    expect(again.players[0].draftedCards.map(toName)).deep.eq([cards[2]]);
    again.players[1].process({type: 'card', cards: [otherCards[0]]});
    expect(again.draftRound).eq(2);
    expect(offer(again.players[1])).to.have.members([cards[0], cards[1], cards[3]]);
    expect(offer(again.players[0])).deep.eq(otherCards.slice(1));
  });
});
