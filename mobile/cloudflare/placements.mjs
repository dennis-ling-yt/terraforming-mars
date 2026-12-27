import {BoardName} from '../../src/common/boards/BoardName.ts';
import {SpaceBonus} from '../../src/common/boards/SpaceBonus.ts';
import {SpaceName} from '../../src/common/boards/SpaceName.ts';
import {Phase} from '../../src/common/Phase.ts';
import {TileType} from '../../src/common/TileType.ts';
import {Board} from '../../src/server/boards/Board.ts';
import {SelectSpace} from '../../src/server/inputs/SelectSpace.ts';

const expansions = new Set(['corpera', 'prelude', 'prelude2']);
const phases = new Set([Phase.PRELUDES, Phase.ACTION, Phase.PRODUCTION, Phase.SOLAR]);
const printed = new Set([SpaceBonus.TITANIUM, SpaceBonus.STEEL, SpaceBonus.PLANT, SpaceBonus.DRAW_CARD]);
const tiles = new Set([
  TileType.GREENERY, TileType.OCEAN, TileType.CITY, TileType.CAPITAL, TileType.COMMERCIAL_DISTRICT,
  TileType.ECOLOGICAL_ZONE, TileType.INDUSTRIAL_CENTER, TileType.LAVA_FLOWS, TileType.MINING_AREA,
  TileType.MINING_RIGHTS, TileType.MOHOLE_AREA, TileType.NATURAL_PRESERVE, TileType.NUCLEAR_ZONE, TileType.RESTRICTED_AREA,
]);

function placement(game, input, path, spaces) {
  const {tile, creditedPlayerId} = input.placement;
  const player = game.players.find(p => p.id === creditedPlayerId);
  if (!player || !tiles.has(tile?.tileType)) return;
  const bonuses = game.phase !== Phase.SOLAR;
  const targets = {};
  const offer = {path, spaces, tileType: tile.tileType, color: player.color, bonuses, targets};
  if (bonuses) {
    if (!Number.isSafeInteger(player.oceanBonus) || player.oceanBonus < 0) return;
    offer.rate = player.oceanBonus;
  }

  const {board} = game;
  for (const space of input.spaces) {
    const {id} = space;
    if (!Object.hasOwn(board.A9, id) && id !== SpaceName.GANYMEDE_COLONY && id !== SpaceName.PHOBOS_SPACE_HAVEN) return;
    if (board.getSpaceOrThrow(id) !== space) return;
    if (space.tile || space.cube || (space.player && space.player !== player) || !space.bonus.every(b => printed.has(b))) continue;
    const target = {};
    if (bonuses) {
      const oceans = board.getAdjacentSpaces(space).filter(Board.isOceanSpace);
      if (oceans.some(s => s.tile.tileType !== TileType.OCEAN)) continue;
      target.bonus = space.bonus;
      target.oceans = oceans.map(s => s.id);
    }
    targets[id] = target;
  }
  if (Object.keys(targets).length) return offer;
}

// Option indexes only identify the same choice while both prompt trees agree.
export function projectPlacements(player, prompt) {
  const {game} = player;
  const input = player.getWaitingFor();
  if (!input || input.optional || !prompt || game.activePlayer !== player || !phases.has(game.phase)) return;
  const options = game.gameOptions;
  if (options.boardName !== BoardName.THARSIS || options.shuffleMapOption ||
      Object.entries(options.expansions).some(([name, enabled]) => enabled && !expansions.has(name))) return;

  const offers = [];
  function match(live, model, path) {
    if (live.type !== model?.type) return false;
    if (live.type === 'or' || live.type === 'and') {
      return Array.isArray(model.options) && live.options.length === model.options.length &&
        live.options.every((child, i) => match(child, model.options[i], [...path, i]));
    }
    if (live.type === 'space') {
      const {spaces} = model;
      if (!(live instanceof SelectSpace) || !Array.isArray(spaces) || spaces.length !== live.spaces.length ||
          new Set(spaces).size !== spaces.length || live.spaces.some((s, i) => s.id !== spaces[i])) return false;
      if (live.placement) {
        const offer = placement(game, live, path, spaces);
        if (offer) offers.push(offer);
      }
    }
    return true;
  }
  if (match(input, prompt, []) && offers.length) return offers;
}
