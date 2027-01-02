// A small, dependency-free boundary for the uploaded server's guest protocol.
// Only the gateway needs the guest URLs. A seat ID grants control of that seat.
import {otherName, playerName, type Difficulty} from './computers.ts';

export type Seat = {id: string; name: string; color: string};
export type CreatedGame = {
  id: string;
  name: string;
  players: Seat[];
  spectatorId: string;
  phase: string;
  activePlayer: string;
  expectedPurgeTimeMs: number;
  gameOptions: GameOptions;
};
export type Units = Record<'megacredits' | 'steel' | 'titanium' | 'plants' | 'energy' | 'heat', number>;
export type Payment = ReturnType<typeof emptyPayment>;

// The server requires every payment key, even those for disabled expansions.
export function emptyPayment() {
  return {
    megacredits: 0,
    steel: 0,
    titanium: 0,
    heat: 0,
    plants: 0,
    microbes: 0,
    floaters: 0,
    lunaArchivesScience: 0,
    spireScience: 0,
    seeds: 0,
    auroraiData: 0,
    graphene: 0,
    kuiperAsteroids: 0,
  };
}

export type PlayCheck = {
  playable: boolean;
  shortfall?: number;
  reserveMissing?: boolean;
  combinedTagsMissing?: boolean;
  requirements: {
    kind: string;
    current: number;
    target: number;
    max: boolean;
    satisfied: boolean;
  }[];
};

// Contextual facts apply even while browsing. A playCheck still belongs
// exclusively to a live, legal action menu.
export type CardResult = {
  preservationBlocked?: boolean;
  when: 'play' | 'played' | 'action' | 'points' | 'copy';
  unit: keyof Units | 'TR' | 'VP' | 'production types' | 'resources';
  amount: number;
  production?: boolean;
  basis?: string;
  count?: number;
  limit?: boolean;
};

export type CardFacts = {
  owner?: string;
  opening?: boolean;
  requirements?: (PlayCheck['requirements'][number] & {waived?: boolean; wild?: number})[];
  losses?: {unit: keyof Units; count: number; current: number; met: boolean; stock?: boolean}[];
  targets?: {unit: keyof Units; count: number; eligible: number; onlySelf: boolean; gainFirst?: boolean};
  lowest?: (keyof Units)[];
  recession?: {name: string; cash: number; atMinimum: boolean}[];
  result?: CardResult;
  dependsOn?: 'placement' | 'copy';
};

export type Card = {
  facts?: CardFacts;
  playCheck?: PlayCheck;

  // Only the current hand and its enabled project offer share these direct effects.
  increases?: {track: 'temperature' | 'oxygen' | 'oceans'; requested: number; guaranteed: number}[];
  name: string;
  calculatedCost?: number;
  comparison?: number;
  discount?: {tag?: string; amount: number}[];
  savings?: {name:string; amount:number}[];
  rebates?: {name:string; amount:number}[];
  resources?: number;
  bonusResource?: (keyof Units)[];
  isDisabled?: boolean;
  warnings?: string[];
  stage?: boolean;
  commitWarning?: string;
  reserveUnits?: Units;
  standardProjectCanPayWith?: Partial<Record<keyof Payment, boolean>>;
};

export type Message = {message: string; data: {type: number; value: string | number | string[]}[]};
type Roster = Pick<PlayerView, 'color'> & {players: Pick<PublicPlayer, 'color' | 'name'>[]};

export function playerByColor<T extends {color: string}>(players: readonly T[], color: string) {
  const matches = players.filter(player => player.color === color);
  return matches.length === 1 ? matches[0] : undefined;
}

export function namedPlayerByColor(view: PlayerView, color?: string) {
  const player = color ? playerByColor(view.players, color) : undefined;
  return typeof player?.name === 'string' && player.name.trim() ? player : undefined;
}

// Matches the numbers in the header, which follow turn order and change each generation.
export function turnNumber(view: PlayerView, color?: string) {
  const player = namedPlayerByColor(view, color);
  return player ? view.players.indexOf(player) + 1 : 0;
}

// Speaks the same number beside a name that shows only its color.
export function turnPosition(view: PlayerView, player: PublicPlayer) {
  const number = view.players.indexOf(player) + 1;
  return number > 0 && `Position ${number} of ${view.players.length}`;
}

/*
 * Names a player for a sentence or a list.
 *
 * Adds the color when two players have the same name. A turn number would change while a message is still on screen.
 */
export function fullName({players, color}: Roster, player: Roster['players'][number]) {
  const name = playerName(player.name);
  const shared = players.some(other => other !== player && playerName(other.name).toLowerCase() === name.toLowerCase());
  return (player.color === color ? name : otherName(name)) + (shared ? ' (' + player.color + ')' : '');
}

export function playerLabel(roster: Roster, color: string) {
  const player = playerByColor(roster.players, color);
  if (!player?.name?.trim()) return color;
  return fullName(roster, player) + (color === roster.color ? ' (you)' : '');
}

// Two standard projects share their names with cards, so the engine marks them. Also cleans a sentence with such names.
export function cardName(name: string) {
  return name.replace(/:SP\b/g, '');
}

export function messageText(msg?: Message | string, roster?: Roster): string {
  if (typeof msg === 'string') return msg;
  if (typeof msg?.message !== 'string') return '';
  if (msg.message === 'Gain ${0} units of a standard resource' && String(msg.data?.[0]?.value) === '1') {
    return 'Gain 1 standard resource';
  }

  // The Director preview relies on the original message key.
  const title = msg.message.replace(/^Would you like pay /, 'Would you like to pay ');
  return title.replace(/\$\{(\d+)\}/g, (token, index) => {
    const item = msg.data?.[Number(index)];
    const value = item?.value;
    // Only LogMessageDataType.PLAYER encodes a player as a color.
    if (item?.type === 2 && roster && typeof value === 'string') return playerLabel(roster, value);
    return Array.isArray(value) ? value.join(', ') : String(value ?? token);
  });
}

export type Prompt = {
  // Only rankPack carries these fields. Indices start at zero.
  index?: number;
  total?: number;
  generation?: number;
  director?: {spendable: number; shortfall: number; discarded: boolean};
  productionLoss?: {resource: keyof Units; amount: number};
  sourceCard?: string;
  loss?: {target: string; resource: keyof Units; amount: number};
  type: string;
  title: string | Message;
  buttonLabel: string;
  warning?: string | Message;
  warnings?: string[];
  optional?: boolean;
  options?: Prompt[];
  initialIdx?: number;
  cards?: Card[];
  min?: number;
  max?: number;
  maxByDefault?: boolean;
  spaces?: string[];
  players?: string[];
  amount?: number;
  include?: (keyof Units)[];
  count?: number;
  paymentOptions?: Partial<Record<keyof Payment | 'lunaTradeFederationTitanium', boolean>>;
  reserveUnits?: Units;
  payProduction?: {cost: number; units: Units};
  microbes?: number;
  floaters?: number;
  spireScience?: number;
  selectBlueCardAction?: boolean;
  showOwner?: boolean;
  purchaseCost?: number;
  goal?: {action: 'Claim' | 'Fund'; description: string; cost: number};
};

export type Action = {type: string; [key: string]: unknown};
export type InputResponse = Action;

export type PublicPlayer = Units & {
  id?: string;
  name: string;
  color: string;
  isActive: boolean;
  needsToDraft?: boolean;
  needsToResearch?: boolean;
  actionsTakenThisRound: number;
  actionsThisGeneration?: string[];
  cardsInHandNbr: number;
  cardCost: number;
  cardDiscount?: number;
  steelValue: number;
  titaniumValue: number;
  megacreditProduction: number;
  steelProduction: number;
  titaniumProduction: number;
  plantProduction: number;
  energyProduction: number;
  heatProduction: number;
  tableau: Card[];
  terraformRating: number;
  lastCardPlayed?: string;
  tags: Record<string, number>;
  victoryPointsByGeneration?: number[];
  victoryPointsBreakdown: Record<
    'total' | 'terraformRating' | 'milestones' | 'awards' | 'greenery' | 'city' | 'victoryPoints',
    number
  > & {
    detailsCards?: {cardName: string; victoryPoint: number}[];
    detailsMilestones?: GoalPoints[];
    detailsAwards?: GoalPoints[];
  };
};
type GoalPoints = {message: string; messageArgs?: string[]; victoryPoint: number};

export type Space = {
  placement?: {event:string; source?:string; actor?:string; tileType?:number};
  id: string;
  a9?: string;
  spaceType: string;
  bonus: number[];
  color?: string;
  tileType?: number;
  highlight?: 'noctis' | 'volcanic';
};
export const placementCategories = ['greenery', 'city', 'Capital', 'Commercial District'] as const;
export type PlacementScores = Partial<Record<typeof placementCategories[number], string[]>>;
export type PlacementOffer = {
  path: number[];
  spaces: string[];
  tileType: number;
  color: string;
  bonuses: boolean;
  rate?: number;
  targets: Record<string, {
    bonus?: number[];
    oceans?: string[];
    own?: PlacementScores;
    rivals?: Record<string, PlacementScores>;
    affected?: string[];
  }>;
};
type Goal = {
  name: string;
  playerName?: string;
  color?: string;
  scores: {color: string; score: number; claimable?: boolean}[];
  snapshot?: {color: string; score: number}[];
};
type GameOptions = {
  boardName: string;
  expansions: Record<string, boolean>;
  draftVariant: boolean;
  initialDraftVariant: boolean;
  preludeDraftVariant: boolean;
  startingCorporations: number;
  startingPreludes: number;
  showVP: string;
  fastModeOption?: boolean;
};
// A newer server can send a bonus this build does not know.
export type GlobalTrack = {steps: number[]; bonuses: {value: number; bonus: string}[]};
export type Game = {
  name: string;
  phase: string;
  generation: number;
  globalsPerGeneration?: {temperature: number; oxygen: number; oceans: number}[];
  step: number;
  expectedPurgeTimeMs: number;
  gameOptions: GameOptions;
  spectatorId: string;
  passedPlayers: string[];
  temperature: number;
  oceans: number;
  oxygenLevel: number;
  // Missing from servers released before the scales.
  globalTracks?: Record<'temperature' | 'oxygen' | 'oceans', GlobalTrack>;
  spaces: Space[];
  awards: Goal[];
  milestones: Goal[];
  deckSize: number;
  discardPileSize: number;

  // When the game was dealt and when it ended. Missing from older servers.
  startedAt?: number;
  endedAt?: number;
};
// `player` is the color of a player named after the start of the line.
export type ActivityPart = {text:string; card?:string; icon?:string; player?:string};
export type ActionEffect =
  | {kind: 'payment'; player: string; unit: keyof Payment | 'energy'; amount: number}
  | {kind: 'stock' | 'production'; player: string; unit: keyof Units; amount: number}
  | {kind: 'tr' | 'draw'; player: string; amount: number}
  | {kind: 'global'; unit: 'temperature' | 'oxygen' | 'oceans'; amount: number}
  | {kind: 'tile'; player: string; space: string; tileType: number; gains?: TileGain[]};
export type TileGain = {kind: 'stock'; unit: keyof Units; amount: number} | {kind: 'draw'; amount: number};
export type ActivityEntry = {
  actor?: string;
  text: string; timestamp: number; private: boolean;
  parts?: ActivityPart[];
  history?: {
    turn?: string;
    action?: string;

    // The action of another player that this line belongs to. Earlier apps count every line with an action as one.
    of?: string;
    actor?: string;
    role?: 'action' | 'result';
    effects?: ActionEffect[];
    counted?: boolean;
    cost?: number;
    paid?: Partial<Payment>;
    tile?: {event: string; id: string};
  };
};
export type TurnEntry = ActivityEntry & {
  generation: number;
  ordinal: number;
  actor?: string;
  kind?: 'card' | 'standard' | 'action' | 'pass' | 'end' | 'change';
  change?: {unit: keyof Units; amount: number; production?: boolean; from?: string};
};
export type TurnWindow = {
  scope: 'start' | 'turn' | 'history';
  boundary?: string;
  incomplete?: boolean;
  entries: TurnEntry[];
  actions: Record<string, number>;
};
export type PlayerView = {
  closed?: boolean;
  computerStatus?: 'playing' | 'paused';
  marker?: string;
  invitedNames?: string[];
  recap?: {sinceMove: boolean; entries: ActivityEntry[]};
  turnWindow?: TurnWindow;
  id: string;
  color: string;
  requestId?: string;

  // The same version always means the same view for the same seat. Older services send none.
  version?: string;

  // The service can send the whole finished game as text.
  copy?: true;
  game: Game;
  players: (PublicPlayer & {
    computer?: Difficulty;
    responseSummary?: {elapsedMs: number; responses: number};

    // How long a player has taken so far, in a game that goes on. The wait that runs now began at `since`.
    timeTaken?: {total: number; since?: number};
  })[];
  thisPlayer: PublicPlayer;
  waitingFor?: Prompt;
  placements?: PlacementOffer[];
  dealtCorporationCards: Card[];
  dealtPreludeCards: Card[];
  dealtProjectCards: Card[];
  cardsInHand: Card[];
  preludeCardsInHand: Card[];
  draftedCards: Card[];
  pickedCorporationCard: Card[];
};

export class GameError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GameError';
    this.status = status;
  }
}

export class StaleTurnError extends GameError {
  constructor() {
    super(409, 'The turn has changed. Refresh the game before you play.');
    this.name = 'StaleTurnError';
  }
}

export function hasRequest(view: PlayerView) {
  return typeof view.requestId === 'string' && !!view.requestId.trim();
}

export function boardKey(player: Pick<PublicPlayer, 'color' | 'name'>) {
  return player.color + ':' + player.name;
}

export function boardSeat(view: PlayerView, key: string) {
  const matches = view.players?.filter(player => boardKey(player) === key);
  const seat = matches?.length === 1 ? matches[0] : undefined;
  return seat?.color && seat.name?.trim() ? seat : undefined;
}

export function viewerSeat(view: PlayerView, player: PublicPlayer = view.thisPlayer) {
  return !!player && player.color === view.color && view.thisPlayer?.color === view.color && player.name === view.thisPlayer.name &&
    !!boardSeat(view, boardKey(player));
}

// Unlike turn order, the seat assigned at creation never rotates. Players only see turn order, so never show this number.
export const colors = ['red', 'green', 'yellow', 'blue', 'black'];
export const seatNumber = (color?: string) => colors.indexOf(color ?? '') + 1;

// Mirror NewGameConfig. The server reads players[].first to set the first seat.
// Drafting applies to research in later generations only.
export function gameConfig(names: readonly string[], draft = false, showVP: 'all' | 'yours' = 'yours', fastMode = false) {
  if (showVP !== 'all' && showVP !== 'yours') throw new GameError(400, 'Choose who can see scores.');
  if (!Array.isArray(names) || names.length < 2 || names.length > colors.length) {
    throw new GameError(400, 'Choose two to five players.');
  }
  if (typeof draft !== 'boolean') throw new GameError(400, 'Choose whether to draft.');
  if (typeof fastMode !== 'boolean') throw new GameError(400, 'Choose whether to use Fast mode.');
  const players = names.map((raw, index) => {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!name || name.length > 20) {
      throw new GameError(400, 'Use 1 to 20 characters per player name.');
    }
    return {name, color: colors[index]!, beginner: false, handicap: 0, first: index === 0};
  });
  if (new Set(players.map((p) => p.name.toLowerCase())).size !== players.length) {
    throw new GameError(400, 'Use a different name for each player.');
  }
  return {
    players,
    boards: ['Tharsis'],
    randomFirstPlayer: false,
    seed: Math.random(),
    expansions: {
      corpera: true,
      prelude: true,
      prelude2: true,
      promo: false,
      venus: false,
      colonies: false,
      turmoil: false,
      community: false,
      ares: false,
      moon: false,
      pathfinders: false,
      ceo: false,
      starwars: false,
      underworld: false,
      deltaProject: false,
      extras: false,
    },
    startingCorporations: 2,
    startingPreludes: 4,
    startingCeos: 3,
    draftVariant: draft,
    initialDraft: false,
    preludeDraftVariant: false,
    ceosDraftVariant: false,
    undoOption: false,
    showTimers: false,
    fastModeOption: fastMode,
    showVP,
    shuffleMapOption: false,
    randomMA: 'No randomization',
    modularMA: false,
    includeFanMA: false,
    solarPhaseOption: false,
    soloTR: false,
    twoCorpsVariant: false,
    aresExtremeVariant: false,
    politicalAgendasExtension: 'Standard',
    removeNegativeGlobalEventsOption: false,
    requiresMoonTrackCompletion: false,
    requiresVenusTrackCompletion: false,
    moonStandardProjectVariant: false,
    moonStandardProjectVariant1: false,
    altVenusBoard: false,
    customCorporationsList: [],
    customColoniesList: [],
    customPreludes: [],
    customCeos: [],
    bannedCards: [],
    includedCards: [],
  };
}

// SelectInitialCards.process consumes these responses in positional order.
export function initialChoice(
  corporation: string,
  preludes: readonly string[],
  projects: readonly string[],
) {
  const choices = [[corporation], [...preludes], [...projects]];
  if (
    preludes.length !== 2 ||
    projects.length > 10 ||
    choices.some((group) => group.some((name) => !name.trim()) || new Set(group).size !== group.length)
  ) {
    throw new GameError(400, 'Choose a corporation, two different preludes, and up to ten projects.');
  }
  return {type: 'initialCards', responses: choices.map((cards) => ({type: 'card', cards}))};
}

export function normalizeServer(server: string): string {
  let url: URL;
  try {
    url = new URL(server.trim());
  } catch {
    throw new GameError(400, 'Enter the full server URL.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new GameError(400, 'Use an HTTP or HTTPS server URL without credentials, query, or fragment.');
  }
  return url.toString().replace(/\/+$/, '');
}

function seatQuery(id: string) {
  if (!/^p[a-zA-Z0-9]+$/.test(id)) throw new GameError(400, 'Invalid player link.');
  return '?id=' + encodeURIComponent(id);
}

export function playerUrl(server: string, id: string) {
  return normalizeServer(server) + '/player' + seatQuery(id);
}

function record(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data);
}

function serverError(status: number, body: unknown) {
  if (status === 400 && record(body)) {
    if (body.id === '#invalid-request-id') return new StaleTurnError();
    if (body.id === '#responding-too-quickly') return new GameError(429, 'Wait a moment and try again.');
    if (body.message === 'Too many cards selected')
      return new GameError(400, 'Choose fewer projects to fit your starting budget.');
  }
  if (status === 401 || status === 403)
    return new GameError(status, 'This game requires a different account or seat.');
  if (status === 404) return new GameError(404, 'Game or player not found. Check your invitation.');
  if (status === 429) return new GameError(429, 'The server is busy. Please wait before trying again.');
  if (status === 400)
    return new GameError(400, 'The server rejected this choice. Refresh and check your selection.');
  return new GameError(
    502,
    'The game server could not complete the request. Refresh before trying again.',
  );
}

function invalidData() {
  return new GameError(502, 'Unexpected game data. Check the game server and refresh.');
}

// Never retry a mutation automatically. A lost reply may mean the turn already advanced.
async function request(url: string, body?: object): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      method: body ? 'POST' : 'GET',
      headers: body ? {'Content-Type': 'application/json'} : {'Cache-Control': 'no-cache'},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      redirect: 'error',
    });
    const data: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw serverError(response.status, data);
    if (!record(data)) throw invalidData();
    return data;
  } catch (error) {
    if (error instanceof GameError) throw error;
    throw new GameError(502, 'Could not reach the game server. Check your connection and refresh.');
  } finally {
    clearTimeout(timer);
  }
}

export async function createGame(
  server: string,
  names: readonly string[],
  draft = false,
  showVP: 'all' | 'yours' = 'yours',
  fastMode = false,
): Promise<CreatedGame> {
  const config = gameConfig(names, draft, showVP, fastMode);
  const data = await request(normalizeServer(server) + '/api/creategame', config);
  // Never assign invites by index unless the response preserves the expected seats.
  if (
    !record(data) ||
    typeof data.id !== 'string' ||
    typeof data.spectatorId !== 'string' ||
    !Array.isArray(data.players) ||
    data.players.length !== config.players.length ||
    !data.players.every(
      (seat, i) =>
        record(seat) &&
        typeof seat.id === 'string' &&
        /^p[a-zA-Z0-9]+$/.test(seat.id) &&
        seat.name === config.players[i]!.name &&
        seat.color === config.players[i]!.color,
    ) ||
    new Set(data.players.map((seat) => seat.id)).size !== config.players.length
  ) {
    throw invalidData();
  }
  return data as CreatedGame;
}

function privateView(data: unknown, id: string): PlayerView {
  if (
    !record(data) ||
    data.id !== id ||
    !record(data.thisPlayer) ||
    !record(data.game) ||
    data.color !== data.thisPlayer.color ||
    !Array.isArray(data.players) ||
    !Array.isArray(data.game.spaces) ||
    !Array.isArray(data.cardsInHand) ||
    !Array.isArray(data.dealtCorporationCards) ||
    !Array.isArray(data.dealtPreludeCards) ||
    !Array.isArray(data.dealtProjectCards) ||
    !Array.isArray(data.preludeCardsInHand) ||
    (data.waitingFor !== undefined && (!record(data.waitingFor) || typeof data.requestId !== 'string'))
  ) {
    throw invalidData();
  }
  return data as PlayerView;
}

export async function getPlayer(server: string, id: string): Promise<PlayerView> {
  return privateView(await request(normalizeServer(server) + '/api/player' + seatQuery(id)), id);
}

export async function submit(server: string, view: PlayerView, response: Action): Promise<PlayerView> {
  if (!view.waitingFor || !view.requestId) throw new StaleTurnError();
  const url = normalizeServer(server) + '/player/input' + seatQuery(view.id);
  return privateView(await request(url, {...response, requestId: view.requestId}), view.id);
}
