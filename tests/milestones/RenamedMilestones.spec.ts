import {expect} from 'chai';
import {Game} from '@/server/Game';
import {Server} from '@/server/models/ServerModel';
import {testGame} from '../TestGame';

describe('Saved milestone pairs', () => {
  for (const [previous, current] of [['Tradesman', 'Trader'], ['Terran5', 'Terran']]) {
    it('keeps separate owners for ' + previous + ' and ' + current + ' across two loads', () => {
      const [game, first, second] = testGame(2);
      const save = game.serialize();
      Reflect.set(save, 'milestones', [previous, current, 'Mayor']);
      Reflect.set(save, 'claimedMilestones', [{name: previous, playerId: first.id}, {name: current, playerId: second.id}]);
      const loaded = Game.deserialize(Game.deserialize(save).serialize());
      expect(loaded.claimedMilestones).to.have.length(2);
      expect(Server.getMilestones(loaded).map((m) => m.color)).to.deep.eq([first.color, second.color, undefined]);
    });
  }
});
