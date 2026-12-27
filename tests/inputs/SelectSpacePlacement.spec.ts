import {expect} from 'chai';
import {CardName} from '@/common/cards/CardName';
import {GlobalParameter} from '@/common/GlobalParameter';
import {TileType} from '@/common/TileType';
import {cast, toID} from '@/common/utils/utils';
import {MiningRightsAres} from '@/server/cards/ares/MiningRightsAres';
import {LandClaim} from '@/server/cards/base/LandClaim';
import {MiningArea} from '@/server/cards/base/MiningArea';
import {MiningRights} from '@/server/cards/base/MiningRights';
import {MoholeArea} from '@/server/cards/base/MoholeArea';
import {ConvertPlants} from '@/server/cards/base/standardActions/ConvertPlants';
import {PlaceCityTile} from '@/server/deferredActions/PlaceCityTile';
import {PlaceGreeneryTile} from '@/server/deferredActions/PlaceGreeneryTile';
import {PlaceOceanTile} from '@/server/deferredActions/PlaceOceanTile';
import {RemoveOceanTile} from '@/server/deferredActions/RemoveOceanTile';
import {OrOptions} from '@/server/inputs/OrOptions';
import {SelectSpace} from '@/server/inputs/SelectSpace';
import {testGame} from '../TestGame';
import {runAllActions} from '../TestingUtils';

describe('SelectSpace placement', () => {
  it('keeps the custom city offer in order and places only after a valid selection', () => {
    const [game, player] = testGame(2);
    const spaces = [game.board.getSpaceOrThrow('26'), game.board.getSpaceOrThrow('18')];
    const placed: Array<string | undefined> = [];
    const input = cast(new PlaceCityTile(player, {spaces, title: 'Pick a space'})
      .andThen((space) => placed.push(space?.id))
      .execute(), SelectSpace);

    expect(input.toModel()).deep.eq({type: 'space', title: 'Pick a space', buttonLabel: 'Place city', spaces: ['26', '18']});
    expect(() => input.process({type: 'space', spaceId: '19'})).to.throw('Space not available');
    expect(placed).deep.eq([]);
    expect(spaces[0].tile).is.undefined;
    expect(input.placement).deep.eq({tile: {tileType: TileType.CITY}, creditedPlayerId: player.id});
    input.process({type: 'space', spaceId: '26'});
    expect(placed).deep.eq(['26']);
    expect(spaces[0].tile?.tileType).eq(TileType.CITY);
  });

  it('identifies deferred greenery, plant conversion and nested final greenery', () => {
    const [game, player] = testGame(2);
    player.plants = player.plantsNeededForGreenery;
    const deferred = cast(new PlaceGreeneryTile(player).execute(), SelectSpace);
    const conversion = new ConvertPlants().action(player);
    player.takeActionForFinalGreenery();
    const final = cast(cast(player.popWaitingFor(), OrOptions).options[0], SelectSpace);
    for (const input of [deferred, conversion, final]) {
      expect(input.placement).deep.eq({tile: {tileType: TileType.GREENERY}, creditedPlayerId: player.id});
      expect(input.toModel().spaces).deep.eq(game.board.getAvailableSpacesForGreenery(player).map(toID));
      expect(input.toModel()).not.to.have.property('placement');
    }
    expect(player.plants).eq(player.plantsNeededForGreenery);
    const oxygen = game.getOxygenLevel();
    final.process({type: 'space', spaceId: '26'});
    expect(game.board.getSpaceOrThrow('26').tile?.tileType).eq(TileType.GREENERY);
    expect(game.getOxygenLevel()).eq(oxygen);
  });

  it('credits the ocean to the player who receives the placement bonus', () => {
    const [game, chooser, creditedPlayer] = testGame(2);
    const input = cast(new PlaceOceanTile(chooser, {creditedPlayer}).execute(), SelectSpace);
    expect(input.placement).deep.eq({tile: {tileType: TileType.OCEAN}, creditedPlayerId: creditedPlayer.id});
    expect(input.toModel().spaces).deep.eq(game.board.getAvailableSpacesForOcean(chooser).map(toID));
    input.process({type: 'space', spaceId: '04'});
    expect(creditedPlayer.steel).eq(2);
    expect(chooser.steel).eq(0);
  });

  it('preserves the World Government annotation and nested model', () => {
    const [game, player] = testGame(2);
    const options = game.worldGovernmentTerraformingInput(player);
    const index = options.options.findIndex((option) => option.annotation === GlobalParameter.OCEANS);
    const ocean = cast(options.options[index], SelectSpace);
    expect(ocean.placement).deep.eq({tile: {tileType: TileType.OCEAN}, creditedPlayerId: player.id});
    expect(options.toModel(player).options[index]).deep.eq({
      type: 'space', title: 'Add an ocean', buttonLabel: 'Save', spaces: game.board.getAvailableSpacesForOcean(player).map(toID),
    });
  });

  it('keeps the generic tile and card even on an ocean reserve', () => {
    const [game, player] = testGame(2);
    new MoholeArea().play(player);
    runAllActions(game);
    const input = cast(player.popWaitingFor(), SelectSpace);
    const tile = {tileType: TileType.MOHOLE_AREA, card: CardName.MOHOLE_AREA};
    expect(input.placement).deep.eq({tile, creditedPlayerId: player.id});
    input.process({type: 'space', spaceId: input.spaces[0].id});
    expect(input.spaces[0].tile).deep.eq(tile);
  });

  for (const {Card, tileType} of [
    {Card: MiningArea, tileType: TileType.MINING_AREA},
    {Card: MiningRights, tileType: TileType.MINING_RIGHTS},
  ]) {
    it('identifies ' + Card.name + ' before the deferred production gain', () => {
      const [game, player] = testGame(2);
      game.addCity(player, game.board.getSpaceOrThrow('08'));
      const input = cast(new Card().play(player), SelectSpace);
      expect(input.placement).deep.eq({tile: {tileType}, creditedPlayerId: player.id});
      const target = input.spaces[0];
      input.process({type: 'space', spaceId: target.id});
      expect(target.tile).is.undefined;
      runAllActions(game);
      expect(target.tile?.tileType).eq(tileType);
    });
  }

  it('leaves claims, removals, lookalike prompts and uncertain mining tiles unmarked', () => {
    class ProductionOnly extends MiningRights {
      protected override readonly placeTile = false;
    }
    const [game, player] = testGame(2);
    game.addOcean(player, game.board.getSpaceOrThrow('04'));
    expect(cast(new LandClaim().play(player), SelectSpace).placement).is.undefined;
    expect(cast(new RemoveOceanTile(player).execute(), SelectSpace).placement).is.undefined;
    expect(new SelectSpace('Add an ocean', game.board.getAvailableSpacesForOcean(player)).placement).is.undefined;
    expect(cast(new MiningRightsAres().play(player), SelectSpace).placement).is.undefined;
    expect(cast(new ProductionOnly().play(player), SelectSpace).placement).is.undefined;
  });
});
