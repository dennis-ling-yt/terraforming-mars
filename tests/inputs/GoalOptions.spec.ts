import {expect} from 'chai';
import {Phase} from '../../src/common/Phase';
import {NirgalEnterprises} from '../../src/server/cards/prelude2/NirgalEnterprises';
import {addGreenery, testGame} from '../TestingUtils';

describe('Milestone and award choices', () => {
  for (const nirgal of [false, true]) {
    it('shows the actual cost to claim Gardener' + (nirgal ? ' with Nirgal Enterprises' : ''), () => {
      const [game, player] = testGame(2);
      game.phase = Phase.ACTION;
      if (nirgal) {
        player.playedCards.push(new NirgalEnterprises());
      }
      for (let i = 0; i < 3; i++) {
        addGreenery(player);
      }
      player.megaCredits = 10;
      const actions = player.getActions();
      const menu = actions.toModel(player);
      const index = menu.options.findIndex((o) => o.title === 'Claim a milestone');
      const claim = menu.options[index];
      if (claim.type !== 'or') {
        throw Error('Missing claim menu');
      }
      const item = claim.options.findIndex((o) => o.title === 'Gardener');
      const option = claim.options[item];
      if (option.type !== 'option') {
        throw Error('Missing Gardener');
      }
      expect(option.goal).to.deep.equal({action: 'Claim', description: 'Own 3 greenery tiles', cost: nirgal ? 0 : 8});
      const awards = menu.options.flatMap((o) => o.type === 'or' ? o.options : []);
      const miner = awards.find((o) => o.title === 'Miner');
      if (miner?.type !== 'option') {
        throw Error('Missing Miner');
      }
      expect(miner.goal).to.deep.equal({action: 'Fund', description: 'Have the most steel and titanium', cost: nirgal ? 0 : 8});
      player.setWaitingFor(actions);
      player.process({type: 'or', index, response: {type: 'or', index: item, response: {type: 'option'}}});
      game.drainQueue(() => {});
      expect(game.claimedMilestones).to.have.length(1);
      expect(10 - player.megaCredits).to.eq(option.goal?.cost);
    });
  }
});
