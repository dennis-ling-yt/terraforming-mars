import {expect} from 'chai';
import {LogMessageDataType} from '@/common/logs/LogMessageDataType';
import {cast} from '@/common/utils/utils';
import {VanAllen} from '@/server/cards/ceos/VanAllen';
import {NirgalEnterprises} from '@/server/cards/prelude2/NirgalEnterprises';
import {StagedProtests} from '@/server/cards/underworld/StagedProtests';
import {Game} from '@/server/Game';
import {OrOptions} from '@/server/inputs/OrOptions';
import {Briber} from '@/server/milestones/Briber';
import {Tag} from '@/common/cards/Tag';
import {fakeCard} from '../TestingUtils';
import {testGame} from '../TestGame';

describe('Prices on translated goal menus', () => {
  for (const [card, claim, normal, fund] of [
    [undefined, 20, 8, 8],
    [new VanAllen(), 0, 0, 8],
    [new NirgalEnterprises(), 12, 0, 0],
    [new StagedProtests(), 28, 16, 16],
  ] as const) {
    it('prices every goal when the menu opens with ' + (card?.name ?? 'normal costs'), () => {
      const [game, player] = testGame(2);
      player.megaCredits = 50;
      player.setTerraformRating(35);
      game.milestones.push(new Briber());
      if (card instanceof StagedProtests) {
        card.play(player);
      }
      if (card) {
        player.playedCards.push(card);
      }
      const actions = player.getActions();
      const claims = cast(actions.options.find((o) => o.title === 'Claim a milestone'), OrOptions);
      const awards = cast(actions.options.find((o) => o instanceof OrOptions && o.options.some((option) =>
        typeof option.buttonLabel === 'object' && option.buttonLabel.data[0]?.type === LogMessageDataType.AWARD)), OrOptions);
      claims.options.reverse();
      awards.options.reverse();
      for (const option of [...claims.options, ...awards.options]) {
        option.title = 'Choisir';
        if (typeof option.buttonLabel === 'object') {
          option.buttonLabel.data.unshift({type: LogMessageDataType.STRING, value: 'Briber'});
          option.buttonLabel.message = 'Choisir ${1}';
        }
      }
      game.generation++;
      for (const menu of [claims, awards]) {
        const model = menu.toModel(player);
        expect(model.options).to.have.length(menu === awards ? game.awards.length : 2);
        for (const option of model.options) {
          if (option.type !== 'option' || typeof option.buttonLabel === 'string') {
            throw Error('Expected translated goal');
          }
          const isAward = menu === awards;
          const {type, value} = option.buttonLabel.data[1];
          expect(type).to.eq(isAward ? LogMessageDataType.AWARD : LogMessageDataType.MILESTONE);
          const goal = (isAward ? game.awards : game.milestones).find((g) => g.name === value);
          const cost = isAward ? fund : value === 'Briber' ? claim : normal;
          expect(option.goal).to.deep.equal({action: isAward ? 'Fund' : 'Claim', cost, description: goal?.description});
        }
      }
    });
  }

  it('keeps both Terran choices from a saved board', () => {
    const [game] = testGame(2);
    const save = game.serialize();
    Reflect.set(save, 'milestones', ['Terran5', 'Terran', 'Mayor']);
    const player = Game.deserialize(save).players[0];
    player.megaCredits = 10;
    player.playedCards.push(fakeCard({tags: Array(5).fill(Tag.EARTH)}));
    const claims = cast(player.getActions().options.find((o) => o.title === 'Claim a milestone'), OrOptions);
    expect(claims.toModel(player).options.map((o) => [o.title, o.type === 'option' && o.goal?.cost]))
      .deep.eq([['Terran5', 8], ['Terran', 8]]);
  });
});
