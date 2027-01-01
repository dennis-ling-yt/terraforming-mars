// Shared semantic colors, typography, layout and game symbols. Use the key,
// never the color alone, to convey what an icon or a control means.
import type {ComponentProps} from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';
import type {Units} from './game';

export type GameGlyph = ComponentProps<typeof Ionicons>['name'] | keyof Units | `tag-${string}` | `res-${string}`
  | 'oceans' | 'cards' | 'tr' | 'temperature' | 'oxygen';
export const boardIcons = {ocean: 'oceans', card: 'cards'} as const;

export const c = {
  controlEdge: '#899ab0',
  lens: '#fff2',
  glass: '#1a2230f2',
  blurredGlass: '#1a223099',
  glassRim: 'inset 0px 0px 0px 0.5px #ffffff2e, inset 0px 1px 0px 0px #ffffff1f',
  glassShadow: '0px 8px 24px 0px #00000066',
  discount: '#54ff87',
  selectedCard: '#37e8bd',
  lockedCard: '#ff6846',
  cardCheck: '#005445',
  selectedText: '#004c3f',
  caution: '#603306',
  bg: '#04060a',
  panel: '#1a2230',
  stripe: '#ffffff08',
  raised: '#283242',
  line: '#39465a',
  muted: '#b2bfd2',
  cyan: '#69d6ff',
  passArrow: '#a4b3c4',
  body: '#d6deea',
  white: '#ffffff',
  hot: '#ff9886',
  mint: '#91e9ae',
  blocked: '#ff9e90',
  revision: '#c6deff',
  revisionSurface: '#253851',
  selected: '#16442e',
  ready: '#206038',
  warning: '#ffc294',
  ink: '#090f19',
  gold: '#ffda8a',
  shade: '#050811ce',
  error: '#542832',
  switchOn: '#318955',
  switchOff: '#68788e',
  passSurface: '#392423',
  price: '#423121',
  cardText: '#30353d',
  cardLine: '#8693a6',
  effect: '#d5dfea',
  metal: '#c8cbd0',
  multiplier: '#384657d9',
  minimum: '#ffcd40',
  maximum: '#ff6846',
  requirementEdge: '#704314',
  anyPlayer: '#c91d0c',
  production: '#5a3322',
  pointsEdge: '#59230e',
  blocker: '#832710',
  ocean: '#1c79b8',
  greenery: '#397d56',
  city: '#747780',
  capital: '#497491',
  ecologicalZone: '#417044',
  lava: '#a84926',
  oceanReserve: '#3f7491cc',
  volcanicLand: '#773828',
  land: '#49251ecc',
  specialTile: '#905525',
  mapMark: '#ffe7d7',
};

export const playerColors: Record<string, string> = {
  red: '#ff7475', green: '#96e891', yellow: '#ffde70', blue: '#6eafff', black: '#08090c',
  purple: '#cc94ff', orange: '#ff9766', pink: '#ffaadb', turquoise: '#60ebdf', clear: c.white,
  neutral: '#acbac3', bronze: '#cc9966',
};

export function playerColor(color: string) {
  return playerColors[color] ?? c.muted;
}

export const layout = {tap: 44, gutter: 16, radius: 10, small: 6, gap: 8, maxWidth: 620, compact: 365};
export function phoneScale(width: number) {
  return Math.min(1, Math.max(0.85, width / 440));
}

export const size = {
  title: 28, completion: 22, heading: 20, stock: 18, amount: 17, head: 16, body: 15, metric: 14, feedback: 14,
  small: 13, caption: 11, compact: 10, fine: 9,
};
export const display = {fontFamily: 'Prototype', color: c.white};
export const uiEmphasis = {fontWeight: '600' as const, color: c.white};
export const type = {
  title: {...display, fontSize: size.title, lineHeight: 34},
  heading: {...display, fontSize: size.heading, lineHeight: 26},
  head: {...display, fontSize: size.head, lineHeight: 21},
  strong: {...display, fontSize: size.body, lineHeight: 20},
  body: {fontSize: size.body, lineHeight: 22, color: c.body},
  small: {fontSize: size.small, lineHeight: 18, color: c.muted},
  label: {
    ...display,
    fontSize: size.caption,
    lineHeight: 16,
    letterSpacing: 1,
    color: c.mint,
    textTransform: 'uppercase' as const,
  },
};

export const smallCard = {
  pad: 4, gap: 4, coin: 20, tag: 16, reqIcon: 12, reqText: size.fine, icon: 18,
  name: [size.small, size.caption], between: 3, points: 18,
} as const;
export const largeCard = {
  pad: 8, gap: 8, coin: 24, tag: 20, reqIcon: 14, reqText: size.caption, icon: 22,
  name: [size.body, size.small], between: 4, points: 26,
} as const;
export type CardSize = {
  pad: number; gap: number; coin: number; tag: number; reqIcon: number; reqText: number; icon: number;
  name: readonly [number, number]; between: number; points: number;
};

export function readerSize(width: number): CardSize {
  const icon = Math.round(width / 8);
  return {...largeCard, pad: Math.round(width / 25), coin: icon + 5, tag: icon - 2, icon,
    reqIcon: Math.round(icon * 0.7), reqText: Math.round(icon * 0.5), points: icon + 2,
    name: [Math.round(icon * 0.7), Math.round(icon * 0.55)]};
}
export const compactHeader = {coin: 18, tag: 14, reqIcon: 10, between: 2};
export const faceLayout = {
  tagGap: 1, pieceGap: 2, bandPad: 3, rowGap: 4, wild: 24, badge: 14, radius: 3,
  captionLine: 14, lineRatio: 1.2, detailWidth: 320, maxScale: 1.5, edge: 2,
};
export const plate = {
  header: [c.white, '#b9bdc3'],
  body: ['#f1f2f3', c.metal],
  inventory: ['#c9cdd2', '#8b919b'],
  points: ['#a94d1b', '#843516'],
} as const;
type Gradient = readonly [string, string, ...Array<string>];
export const kinds: Record<string, Gradient> = {
  corporation: ['#e0ac43', '#ffe094', '#e0ac43'],
  prelude: ['#de6ba6', '#f8b0d0', '#de6ba6'],
  automated: ['#459e35', '#80ca4e', '#459e35'],
  active: ['#2995d6', '#67c2f2', '#2995d6'],
  event: ['#e8552c', '#ff914d', '#e8552c'],
  standard: ['#999fa8', '#ccd1d9', '#999fa8'],
};
type Symbol = {label: string; icon: GameGlyph; color: string};
export const resources: Record<keyof Units, Symbol & {gradient: Gradient}> = {
  megacredits: {label: 'M€', icon: 'megacredits', color: c.gold, gradient: ['#ffc54b', '#de931d']},
  steel: {label: 'Steel', icon: 'steel', color: '#f5c29b', gradient: ['#925d35', '#784728']},
  titanium: {label: 'Titanium', icon: 'titanium', color: '#ced9f0', gradient: ['#65666b', '#2b2c31']},
  plants: {label: 'Plants', icon: 'plants', color: '#a9ed9b', gradient: ['#437e26', '#326719']},
  energy: {label: 'Energy', icon: 'energy', color: '#e4afff', gradient: ['#9d36a3', '#6d207b']},
  heat: {label: 'Heat', icon: 'heat', color: '#ff9a7b', gradient: ['#c73b20', '#a92713']},
};
export const tags: Record<string, Omit<Symbol, 'color'>> = {
  plant: {icon: 'tag-plant', label: 'Plant'},
  building: {icon: 'tag-building', label: 'Building'},
  space: {icon: 'tag-space', label: 'Space'},
  animal: {icon: 'tag-animal', label: 'Animal'},
  science: {icon: 'tag-science', label: 'Science'},
  microbe: {icon: 'tag-microbe', label: 'Microbe'},
  jovian: {icon: 'tag-jovian', label: 'Jovian'},
  earth: {icon: 'tag-earth', label: 'Earth'},
  city: {icon: 'tag-city', label: 'City'},
  power: {icon: 'tag-power', label: 'Power'},
  wild: {icon: 'tag-wild', label: 'Wild'},
};

export const turnSymbols = {
  project: {icon: 'cards', color: c.mint},
  standard: {icon: 'construct', color: '#9fceff'},
  activate: {icon: 'flash', color: resources.energy.color},
  plants: resources.plants,
  heat: resources.heat,
  claim: {icon: 'flag', color: c.gold},
  fund: {icon: 'trophy', color: c.gold},
  sell: resources.megacredits,
  end: {icon: 'play-skip-forward', color: c.muted},
  pass: {icon: 'stop-circle', color: c.hot},
} satisfies Record<import('./turnGuide').TurnAction, {icon: GameGlyph; color: string}>;
