import data from './card-data.json';

export type Icon =
  | {i: string; n?: number; any?: true; tag?: string; x?: string; no?: true}
  | {s: string}
  | {t: string}
  | {box: Production};
export type Production = {m: Icon[][]; p: Icon[][]; star?: true};
export type Req = {i: string; n: number; max?: true; any?: true; prod?: true};
export type Fx = {c: Icon[]; d: '->' | ':'; r: Icon[]; or?: true};
export type Vp = number | {points: number; per: number; item: Icon; star?: true; once?: true};
export type Face = {req?: Req[]; fx?: Fx[]; prod?: Production; out?: Icon[][]; vp?: Vp};

export type Info = {
  type: string;
  description: string;
  tags: string[];
  requirements: string;
  cost?: number;
  startingMegaCredits?: number;
  cardCost?: number;
  resourceType?: string;
  hasAction?: boolean;
  face?: Face;
  w?: number[];
};
const cards = data as Record<string, Info>;
const standards: Record<string, Face> = {
  'Power Plant:SP': {prod:{m:[],p:[[{i:'energy'}]]}},
  'Asteroid:SP': {out:[[{i:'temperature'}]]},
  Aquifer: {out:[[{i:'oceans'}]]},
  Greenery: {out:[[{i:'greenery',tag:'oxygen'}]]},
  City: {out:[[{i:'city'}]],prod:{m:[],p:[[{i:'megacredits'}]]}},
  'Sell Patents': {out:[[{i:'cards'},{s:'->'},{i:'megacredits'}]]},
};
export function cardInfo(name: string): Info {
  return Object.hasOwn(cards, name)
    ? cards[name]
    : {type: '', description: '', requirements: '', tags: [], face:Object.hasOwn(standards,name) ? standards[name] : undefined};
}
