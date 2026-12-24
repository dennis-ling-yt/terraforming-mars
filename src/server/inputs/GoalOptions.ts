import {LogMessageDataType} from '@/common/logs/LogMessageDataType';
import {SelectOptionModel} from '@/common/models/PlayerInputModel';
import {IPlayer} from '../IPlayer';
import {IAward} from '../awards/IAward';
import {IMilestone} from '../milestones/IMilestone';
import {OrOptions} from './OrOptions';

export class GoalOptions<T extends IMilestone | IAward> extends OrOptions {
  private readonly goals = new Map<string, NonNullable<SelectOptionModel['goal']>>();
  private readonly kind: LogMessageDataType;

  constructor(action: 'Claim' | 'Fund', goals: ReadonlyArray<T>, cost: (goal: T) => number) {
    super();
    this.kind = action === 'Claim' ? LogMessageDataType.MILESTONE : LogMessageDataType.AWARD;
    for (const goal of goals) {
      this.goals.set(goal.name, {action, description: goal.description, cost: cost(goal)});
    }
  }

  public override toModel(player: IPlayer) {
    const model = super.toModel(player);
    for (const option of model.options) {
      if (option.type !== 'option' || typeof option.buttonLabel === 'string') {
        continue;
      }
      const ref = option.buttonLabel.data.find((entry) => entry.type === this.kind);
      if (ref && typeof ref.value === 'string') {
        const goal = this.goals.get(ref.value);
        if (goal) {
          option.goal = goal;
        }
      }
    }
    return model;
  }
}
