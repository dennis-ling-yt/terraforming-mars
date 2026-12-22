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
export function cardInfo(name: string): Info {
  return Object.hasOwn(cards, name)
    ? cards[name]
    : {type: '', description: '', requirements: '', tags: []};
}
