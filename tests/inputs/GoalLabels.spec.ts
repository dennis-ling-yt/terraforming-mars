import {expect} from 'chai';
import {LogMessageDataType} from '@/common/logs/LogMessageDataType';
import {testGame} from '../TestGame';

describe('Goal labels', () => {
  it('pairs translated buttons with the priced choices used on phones', () => {
    const [, player] = testGame(2);
    player.setTerraformRating(35);
    player.megaCredits = 8;
    const menu = player.getActions().toModel(player);
    const choices = menu.options.flatMap((o) => o.type === 'or' ? o.options : []);
    for (const [name, action, type] of [
      ['Terraformer', 'Claim', LogMessageDataType.MILESTONE],
      ['Miner', 'Fund', LogMessageDataType.AWARD],
    ] as const) {
      const choice = choices.find((o) => o.title === name);
      expect(choice).to.deep.include({buttonLabel: {message: action + ' - (${0})', data: [{type, value: name}]}});
      expect(choice).to.have.property('goal').that.includes({action, cost: 8});
    }
  });
});
