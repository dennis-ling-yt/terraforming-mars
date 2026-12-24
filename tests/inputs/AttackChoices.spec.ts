import {expect} from 'chai';
import {cast} from '@/common/utils/utils';
import {CardName} from '@/common/cards/CardName';
import {Resource} from '@/common/Resource';
import {HiredRaiders} from '@/server/cards/base/HiredRaiders';
import {Sabotage} from '@/server/cards/base/Sabotage';
import {Virus} from '@/server/cards/base/Virus';
import {ProtectedHabitats} from '@/server/cards/base/ProtectedHabitats';
import {BotanicalExperience} from '@/server/cards/pathfinders/BotanicalExperience';
import {MonsInsurance} from '@/server/cards/promo/MonsInsurance';
import {RemoveAnyPlants} from '@/server/deferredActions/RemoveAnyPlants';
import {OrOptions} from '@/server/inputs/OrOptions';
import {testGame} from '../TestGame';

describe('Attack choice models', () => {
  for (const card of [new HiredRaiders(), new Sabotage()]) {
    it(card.name + ' exposes the exact losses for low stock and leaves skip alone', () => {
      const [, player, target] = testGame(2);
      target.steel = target.megaCredits = target.titanium = 1;
      const menu = cast(card.play(player), OrOptions);
      const model = menu.toModel(player);
      const resources = card instanceof Sabotage ? [Resource.TITANIUM, Resource.STEEL, Resource.MEGACREDITS] :
        [Resource.STEEL, Resource.MEGACREDITS];
      expect(model.sourceCard).eq(card.name);
      expect(Object.keys(JSON.parse(JSON.stringify(model)))).deep.eq(['title', 'buttonLabel', 'type', 'options', 'sourceCard', 'initialIdx']);
      expect(model.options.slice(0, -1).map((o) => o.type === 'option' && o.loss))
        .deep.eq(resources.map((resource) => ({resource, target: target.color, amount: 1})));
      expect(model.options.at(-1)).not.to.have.property('loss');
      menu.options[resources.indexOf(Resource.STEEL)].cb();
      expect(target.steel).eq(0);
    });
  }

  for (const source of [CardName.VIRUS, CardName.ASTEROID]) {
    it(source + ' preserves protected targets, rounded damage and own-plant warnings', () => {
      const [, player, target, protectedPlayer] = testGame(3);
      target.plants = protectedPlayer.plants = 5;
      player.plants = 2;
      target.playedCards.push(new BotanicalExperience());
      protectedPlayer.playedCards.push(new ProtectedHabitats());
      const choice = source === CardName.VIRUS ? new Virus().play(player) : new RemoveAnyPlants(player, 3, undefined, source).execute();
      const menu = cast(choice, OrOptions);
      const model = menu.toModel(player);
      expect(model.sourceCard).eq(source);
      expect(model.options).to.have.length(3);
      const amount = source === CardName.VIRUS ? 3 : 2;
      expect(model.options[0]).to.deep.include({loss: {target: target.color, resource: Resource.PLANTS, amount}});
      expect(model.options.find((o) => o.type === 'option' && o.loss?.target === player.color))
        .to.deep.include({warnings: ['removeOwnPlants'], loss: {target: player.color, resource: Resource.PLANTS, amount: 2}});
      menu.options[0].cb();
      expect(target.plants).eq(5 - amount);
    });
  }

  it('preserves the source only on solo menus that already identify a card', () => {
    const [, player] = testGame(1);
    const insurance = new MonsInsurance();
    insurance.play(player);
    player.playedCards.push(insurance);
    player.megaCredits = 10;
    for (const [choice, source] of [
      [new HiredRaiders().play(player), undefined],
      [new Virus().play(player), undefined],
      [new Sabotage().play(player), CardName.SABOTAGE],
      [new RemoveAnyPlants(player, 3, undefined, CardName.ASTEROID).execute(), CardName.ASTEROID],
    ] as const) {
      const model = cast(choice, OrOptions).toModel(player);
      expect(model.sourceCard).eq(source);
      for (const option of model.options) {
        expect(option).not.to.have.property('loss');
      }
    }
  });
});
