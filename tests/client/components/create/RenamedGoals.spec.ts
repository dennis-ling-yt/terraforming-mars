import {expect} from 'chai';
import {JSONProcessor} from '@/client/components/create/JSONProcessor';
import {defaultCreateGameModel} from '@/client/components/create/defaultCreateGameModel';

describe('Remembered milestones', () => {
  it('maps retired names to selectable goals without repeating a merged pair', () => {
    const model = defaultCreateGameModel();
    new JSONProcessor(model).applyJSON({
      players: [{name: 'You', color: 'red'}], solarPhaseOption: false, randomMA: 'Manual',
      customMA: {milestones: ['Tradesman', 'Terran5', 'Trader', 'Mayor'], awards: ['Miner', 'Banker', 'Scientist']},
    });
    expect(model.goals.selected.milestones).deep.eq(['Trader', 'Terran', 'Mayor']);
  });
});
