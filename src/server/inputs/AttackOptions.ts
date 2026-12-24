import {CardName} from '@/common/cards/CardName';
import {Warning} from '@/common/cards/Warning';
import {Message} from '@/common/logs/Message';
import {OrOptionsModel, SelectOptionModel} from '@/common/models/PlayerInputModel';
import {Resource} from '@/common/Resource';
import {IPlayer} from '../IPlayer';
import {PlayerInput} from '../PlayerInput';
import {OrOptions} from './OrOptions';
import {SelectOption} from './SelectOption';

export class AttackOptions extends OrOptions {
  constructor(private readonly source: CardName | undefined, ...options: Array<PlayerInput>) {
    super(...options);
  }

  public override toModel(player: IPlayer): OrOptionsModel {
    // Installed phones use the serialized prompt as a draft key, including field order.
    const {initialIdx, ...model} = super.toModel(player);
    if (this.source !== undefined) {
      model.sourceCard = this.source;
    }
    return initialIdx === undefined ? model : {...model, initialIdx};
  }
}

export class LossOption extends SelectOption {
  private readonly loss: NonNullable<SelectOptionModel['loss']>;

  constructor(title: Message, target: IPlayer, resource: Resource, amount: number, button?: string, warnings?: ReadonlyArray<Warning>) {
    super(title, button, warnings);
    this.loss = {target: target.color, resource, amount};
  }

  public override toModel() {
    return {...super.toModel(), loss: this.loss};
  }
}
