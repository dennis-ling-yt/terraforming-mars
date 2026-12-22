import data from './card-data.json';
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
};
const cards: Record<string, Info> = data;
export function cardInfo(name: string): Info {
  return Object.hasOwn(cards, name)
    ? cards[name]
    : {type: '', description: '', requirements: '', tags: []};
}
