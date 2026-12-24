import {Message} from '../../common/logs/Message';
import {PlayerInput} from '../PlayerInput';
import {BasePlayerInput} from '../PlayerInput';
import {InputResponse, isSelectOptionResponse} from '../../common/inputs/InputResponse';
import {SelectOptionModel} from '../../common/models/PlayerInputModel';
import {Warning} from '../../common/cards/Warning';
import {InputError} from './InputError';

export class SelectOption extends BasePlayerInput<undefined> {
  private loss?: SelectOptionModel['loss'];
  private goal?: SelectOptionModel['goal'];
  public warnings: ReadonlyArray<Warning> | undefined = undefined;
  constructor(
    title: string | Message,
    buttonLabel: string | Message = 'Confirm',
    warnings: ReadonlyArray<Warning> | undefined = undefined,
  ) {
    super('option', title);
    this.buttonLabel = buttonLabel;
    this.warnings = warnings;
  }

  public setLoss(loss: NonNullable<SelectOptionModel['loss']>): this {
    this.loss = loss;
    return this;
  }

  public setGoal(action: 'Claim' | 'Fund', description: string, cost: number): this {
    this.goal = {action, description, cost};
    return this;
  }
  public override toModel(): SelectOptionModel {
    return {
      title: this.title,
      buttonLabel: this.buttonLabel,
      type: 'option',
      warnings: this.warnings,
      ...(this.loss ? {loss: this.loss} : {}),
      ...(this.goal ? {goal: this.goal} : {}),
    };
  }
  public process(response: InputResponse): PlayerInput | undefined {
    if (!isSelectOptionResponse(response)) {
      throw new InputError('Not a valid SelectOptionResponse');
    }
    return this.cb(undefined);
  }
}
