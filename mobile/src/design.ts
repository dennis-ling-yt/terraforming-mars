// Shared semantic colors, typography, layout and game symbols. Use the key,
// never the color alone, to convey what an icon or a control means.
import type {ComponentProps} from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';
import type {Units} from './game';
export type CustomGlyph =
  | 'terraform-rating' | 'steel-tools' | 'titanium-plate' | 'banknote'
  | 'volcano' | 'ocean-wave' | 'playing-card'
  | 'microbe-cell' | 'jovian-bands';
export type GameGlyph = ComponentProps<typeof Ionicons>['name'] | CustomGlyph;
export const boardIcons = {volcanic: 'volcano', ocean: 'ocean-wave', card: 'playing-card'} as const;
export const c = {
  bg: '#0c141e',
  panel: '#182532',
  raised: '#243746',
  line: '#304356',
  muted: '#acc1ce',
  body: '#d0dde3',
  white: '#f8f5eb',
  hot: '#ff9766',
  mint: '#93e3cc',
  blocked: '#ff818b',
  revision: '#bbd9ff',
  revisionSurface: '#20354b',
  selected: '#153735',
  warning: '#ffb487',
  ink: '#20150f',
  gold: '#ffcf79',
  shade: '#060f1bc9',
};
export const layout = {tap: 44, gutter: 16, radius: 16, small: 10, gap: 8, maxWidth: 620};
const display = {fontFamily: 'SpaceBold', color: c.white};
export const type = {
  title: {...display, fontSize: 32, letterSpacing: -1.2, lineHeight: 38},
  heading: {...display, fontSize: 23, lineHeight: 29, letterSpacing: -0.65},
  head: {...display, fontSize: 19, lineHeight: 24, letterSpacing: -0.4},
  strong: {...display, fontSize: 17, lineHeight: 21, letterSpacing: -0.32},
  body: {fontSize: 15, lineHeight: 22, color: c.body},
  small: {fontSize: 13, lineHeight: 18, color: c.muted},
  label: {
    fontFamily: 'SpaceBold',
    fontSize: 12,
    lineHeight: 17,
    letterSpacing: 1.2,
    color: c.mint,
    textTransform: 'uppercase' as const,
  },
};
type Symbol = {label: string; icon: GameGlyph; color: string};
export const resources: Record<keyof Units, Symbol> = {
  megacredits: {label: 'M€', icon: 'banknote', color: c.gold},
  steel: {label: 'Steel', icon: 'steel-tools', color: '#eeb18d'},
  titanium: {label: 'Titanium', icon: 'titanium-plate', color: '#b1d2fb'},
  plants: {label: 'Plants', icon: 'leaf', color: '#94df9c'},
  energy: {label: 'Energy', icon: 'flash', color: '#deb0ff'},
  heat: {label: 'Heat', icon: 'flame', color: '#ff927a'},
};
export const tags: Record<string, Symbol> = {
  plant: {...resources.plants, label: 'Plant'},
  building: {...resources.steel, label: 'Building'},
  space: {...resources.titanium, label: 'Space', icon: 'rocket'},
  animal: {icon: 'paw', label: 'Animal', color: '#ffbb96'},
  science: {icon: 'flask', label: 'Science', color: '#aedef4'},
  microbe: {icon: 'microbe-cell', label: 'Microbe', color: '#c5ec89'},
  jovian: {icon: 'jovian-bands', label: 'Jovian', color: '#ffb682'},
  earth: {icon: 'earth', label: 'Earth', color: '#7ad7ef'},
  city: {icon: 'business', label: 'City', color: '#f7c2d8'},
  power: {...resources.energy, label: 'Power'},
  wild: {icon: 'sparkles', label: 'Wild', color: c.white},
};
export const kinds: Record<string, string> = {
  corporation: c.hot,
  prelude: '#e1afff',
  automated: c.mint,
  active: '#8fcaff',
  event: '#ff9c91',
};

export const turnSymbols = {
  project: {icon: 'playing-card', color: c.mint},
  standard: {icon: 'construct', color: '#9fceff'},
  activate: {icon: 'flash', color: '#deb0ff'},
  plants: resources.plants,
  heat: resources.heat,
  claim: {icon: 'flag', color: c.gold},
  fund: {icon: 'trophy', color: c.gold},
  sell: resources.megacredits,
  end: {icon: 'play-skip-forward', color: c.muted},
  pass: {icon: 'stop-circle', color: c.hot},
} satisfies Record<import('./turnGuide').TurnAction, {icon: GameGlyph; color: string}>;
