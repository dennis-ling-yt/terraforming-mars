import {GameOptionsModel} from './GameOptionsModel';
import {ColonyModel} from './ColonyModel';
import {Color} from '../Color';
import {TurmoilModel} from './TurmoilModel';
import {ClaimedMilestoneModel} from './ClaimedMilestoneModel';
import {FundedAwardModel} from './FundedAwardModel';
import {Phase} from '../Phase';
import {AresData} from '../ares/AresData';
import {SpaceModel} from './SpaceModel';
import {MoonModel} from './MoonModel';
import {PathfindersModel} from './PathfindersModel';
import {SpectatorId} from '../Types';
import {ColonyName} from '../colonies/ColonyName';
import {GlobalParameter} from '../GlobalParameter';
import {Tag} from '../cards/Tag';
import {GlobalParameterThreshold} from '../boards/GlobalParameterTrackBonus';

export type DeckSizeModel = {
  drawPile: number;
  discardPile: number;
};

// Sizes of the decks other than the project deck. A deck is undefined when its expansion is not in the game.
export type OtherDeckSizesModel = {
  corporations: DeckSizeModel;
  preludes: DeckSizeModel | undefined;
  ceos: DeckSizeModel | undefined;
  globalEvents: DeckSizeModel | undefined;
};

// Every value a global parameter can take, ascending, and the bonuses printed along its track.
export type GlobalTrackModel = {
  steps: ReadonlyArray<number>;
  bonuses: ReadonlyArray<GlobalParameterThreshold>;
};

// Common data about a game not assocaited with a player (eg the temperature.)
export type GameModel = {
  aresData: AresData | undefined;
  awards: ReadonlyArray<FundedAwardModel>;
  colonies: ReadonlyArray<ColonyModel>;
  discardedColonies: ReadonlyArray<ColonyName>;
  deckSize: number;
  discardPileSize: number;
  otherDeckSizes: OtherDeckSizesModel;
  expectedPurgeTimeMs: number;
  gameAge: number;
  gameOptions: GameOptionsModel;
  generation: number;
  globalTracks: Record<'temperature' | 'oxygen' | 'oceans', GlobalTrackModel>;
  globalsPerGeneration: ReadonlyArray<Partial<Record<GlobalParameter, number>>>,
  isSoloModeWin: boolean;
  lastSoloGeneration: number,
  milestones: ReadonlyArray<ClaimedMilestoneModel>;
  moon: MoonModel | undefined;
  name: string;
  oceans: number;
  oxygenLevel: number;
  passedPlayers: ReadonlyArray<Color>;
  pathfinders: PathfindersModel | undefined;
  phase: Phase;
  spaces: ReadonlyArray<SpaceModel>;
  spectatorId: SpectatorId;
  step: number;
  tags: ReadonlyArray<Tag>;
  temperature: number;
  isTerraformed: boolean;
  turmoil: TurmoilModel | undefined;
  undoCount: number;
  venusScaleLevel: number;
}
