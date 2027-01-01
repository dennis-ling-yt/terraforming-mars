import type {Card, PlayCheck, PlayerView, Prompt} from './game.ts';
import type {Draft} from './decisions.ts';
import type {Info, Vp} from './cards.ts';
import {compactHeader, faceLayout, largeCard, layout, size, smallCard, type CardSize} from './design.ts';
import {cardEffect} from './effects.ts';
import {cardNotes} from './cardFacts.ts';

/** True when the screen is too narrow, at the player's text size, for side by side labels. */
export function isCompact(width: number, fontScale: number) {
  return Math.min(width, layout.maxWidth) / Math.max(fontScale, 1) < layout.compact;
}

export function cardWidths(width: number, fontScale: number) {
  const page = Math.min(width, layout.maxWidth);
  const wide = !isCompact(width, fontScale);
  const columns = wide ? 3 : 2;
  const across = wide ? 2 : 1;
  const area = page - 2 * layout.gap;
  return {
    columns, across,
    board: (area - (columns - 1) * smallCard.gap) / columns,
    hand: (area - (across - 1) * largeCard.gap) / across,
  } as const;
}

export function fitName(w: ReadonlyArray<number> | undefined, inner: number, sizes: readonly [number, number], name = '') {
  const pieces = name.toUpperCase().replaceAll('-', '- ').split(' ');
  const widths = w ?? pieces.map(piece => piece.length * 0.7);
  function fit(point: number) {
    const capacity = inner / (point * 1.03);
    let used = 0;
    let lines = 1;
    let text = '';
    for (const [i, width] of widths.entries()) {

      // Prototype spaces advance by 0.282 em. Hyphenated pieces join directly.
      const space = i > 0 && !pieces[i - 1]?.endsWith('-');
      const next = used + (space ? 0.282 : 0) + width;
      if (used && next > capacity) {
        lines++;
        text += '\n';
        used = width;
      } else {
        if (space) text += ' ';
        used = next;
      }
      const piece = pieces[i] ?? '';
      if (width > capacity && point === size.fine && !w) {

        // Unknown names can contain words longer than the entire band.
        const chars = Array.from(piece);
        const step = Math.max(1, Math.floor(capacity / 0.7));
        for (let start = 0; start < chars.length; start += step) {
          const chunk = chars.slice(start, start + step);
          if (start) {
            text += '\n';
            lines++;
          }
          text += chunk.join('');
          used = chunk.length * 0.7;
        }
      } else {
        if (width > capacity) lines = Infinity;
        text += piece;
      }
    }
    return {size: point, lines, text};
  }
  const first = fit(sizes[0]);
  if (first.lines === 1) return first;
  for (let point = sizes[1]; point > size.fine; point--) {
    const result = fit(point);
    if (result.lines <= 2) return result;
  }
  return fit(size.fine);
}

/* Spells out the points printed on a card. */
export function pointsLabel(vp: Vp | undefined) {
  if (typeof vp !== 'object') return vp === undefined ? undefined : vp + ' VP';
  const key = 'i' in vp.item ? vp.item.i : '';
  const item = key === 'oceans' ? 'ocean' : key.startsWith('res-') ? key.slice(4)
    : key.startsWith('tag-') ? key.slice(4) + ' tag' : key;
  const here = key.startsWith('res-') ? ' here' : '';
  if (vp.once) return vp.points + ' VP with ' + item + here;
  return vp.points + ' VP per ' + (vp.star ? 'adjacent ' : '') +
    (vp.per === 1 ? item : vp.per + ' ' + (item === 'city' ? 'cities' : item + 's')) + here;
}

export function faceScale(fontScale: number) {
  return Math.min(faceLayout.maxScale, Math.max(fontScale, 1));
}

export function printedTags(info: Info) {
  return info.type === 'event' && !info.tags.includes('event') ? [...info.tags, 'event'] : info.tags;
}

/*
 * Header sizes for a card.
 *
 * Small cards with a requirement and two or more tags need the tighter step.
 */
export function headerSize(info: Info, measurements: CardSize) {
  return measurements === smallCard && info.face?.req && printedTags(info).length >= 2 ? compactHeader : measurements;
}

export type ActionStatus = 'Action ready' | 'Used this generation';
export type BoardCard = {card: Card; info: Info; status?: ActionStatus};

export function cardHeight({card, info, status}: BoardCard, width: number, fontScale: number) {
  const scale = faceScale(fontScale);
  const inner = (width - 2 * smallCard.pad) / scale;
  const fit = fitName(info.w, inner, smallCard.name, card.name);
  const band = fit.lines * Math.ceil(faceLayout.lineRatio * fit.size * scale) + 2 * faceLayout.bandPad;
  const effects = info.type === 'active' ? info.face?.fx?.length ?? 0 : 0;
  const bottom = card.resources || card.bonusResource?.length || status || info.face?.vp !== undefined;
  let height = 2 * smallCard.pad + headerSize(info, smallCard).coin + faceLayout.rowGap + band +
    (effects + (bottom ? 1 : 0)) * (smallCard.icon + faceLayout.rowGap);
  if (info.type === 'active' && !effects) {
    const caption = cardEffect(card.name) ?? '';
    const lines = Math.ceil(caption.length * size.caption * 0.52 / inner);
    height += lines * Math.ceil(faceLayout.captionLine * scale) + faceLayout.rowGap;
  }
  for (const note of cardNotes(card)) {
    const lines = Math.ceil(note.text.length * size.small * 0.54 / inner);
    height += lines * Math.ceil(size.small * faceLayout.lineRatio * scale) + 8;
  }
  return height;
}

export function splitColumns<T>(items: ReadonlyArray<T>, height: (item: T) => number, count: 2 | 3) {
  if (items.length <= count) return Array.from({length: count}, (_, i) => items.slice(i, i + 1));
  const sums = [0];
  items.forEach((item, i) => sums.push(sums[i] + height(item) + smallCard.gap));
  const end = items.length;
  let best = Infinity;
  let cuts = [0, end];
  for (let a = 1; a <= end - count + 1; a++) {
    for (let b = count === 2 ? end : a + 1; b <= end - (count - 2); b++) {
      const tallest = Math.max(sums[a], sums[b] - sums[a], sums[end] - sums[b]);
      if (tallest < best) {
        best = tallest;
        cuts = count === 2 ? [0, a, end] : [0, a, b, end];
      }
    }
  }
  return cuts.slice(1).map((stop, i) => items.slice(cuts[i], stop));
}

export const openingTypes = ['corporation', 'prelude'];

export function byType<T extends BoardCard>(cards: ReadonlyArray<T>, types = [...openingTypes, 'active', 'automated', 'event']) {
  return [...types.flatMap(type => cards.filter(item => item.info.type === type)),
    ...cards.filter(item => !types.includes(item.info.type))];
}

export function turnOptions(view: PlayerView) {
  const p = view.waitingFor;
  return p?.type === 'or' && (p.title === 'Take your first action' || p.title === 'Take your next action')
    ? p.options : undefined;
}

export function isProjectPicker(prompt?: Prompt) {
  return prompt?.type === 'projectCard' && prompt.title === 'Play project card';
}

export function hasMissingCards(prompt?: Prompt) {
  const cards = prompt?.cards;
  return cards !== undefined && (!Array.isArray(cards) || cards.some(card => typeof card?.name !== 'string' || !card.name.trim()));
}

export function projectOffer(view: PlayerView, name: string) {
  const options = turnOptions(view);
  if (!options) return;
  const hand = view.cardsInHand.find(c => c.name === name);
  if (!hand) return;
  const picker = options.find(isProjectPicker);
  if (hasMissingCards(picker)) return;
  return {hand, picker, choice: picker?.cards?.find(c => c.name === name)};
}

export function projectCheck(view: PlayerView, name: string): PlayCheck | undefined {
  const offer = projectOffer(view, name);
  if (!offer) return;
  const {hand, picker, choice} = offer;
  if (!picker) return hand.playCheck?.playable === false ? hand.playCheck : undefined;
  if (!choice) return;
  const playable = !choice.isDisabled;
  return hand.playCheck?.playable === playable ? hand.playCheck : {playable, requirements: []};
}

export function usedActions(view: PlayerView) {
  const {actionsThisGeneration: actions = []} = view.thisPlayer;
  return Array.isArray(actions) && actions.every(name => typeof name === 'string' && name.trim()) ? actions : undefined;
}

export function actionStatus(view: PlayerView, name: string): ActionStatus | undefined {
  const used = usedActions(view);
  if (!used) return;
  if (used.includes(name)) return 'Used this generation';
  if (cardOption(view, 'played', name) >= 0) return 'Action ready';
}

export type CardSection = 'hand' | 'played';
export type CardOrder = 'original' | 'ready' | 'cost' | 'name';

export function orderCards<T extends {card: Card; ready: boolean; cost?: number}>(items: T[], order: CardOrder) {
  if (order === 'original') return items;
  return [...items].sort((a, b) => {
    if (order === 'ready') return Number(b.ready) - Number(a.ready);
    if (order === 'cost') return (a.cost ?? Infinity) - (b.cost ?? Infinity);
    return a.card.name.localeCompare(b.card.name, 'en');
  });
}

function cardOption(view: PlayerView, section: CardSection, name: string) {
  return turnOptions(view)?.findIndex(option =>
    (section === 'hand' ? isProjectPicker(option)
      : option?.type === 'card' && option.selectBlueCardAction) &&
    (option.max ?? 1) === 1 && (option.min ?? 1) <= 1 &&
    !hasMissingCards(option) && option.cards?.some(card => card.name === name && !card.isDisabled)) ?? -1;
}

// Use the original option index, regardless of the order displayed in either tab.
// A shortcut only prepares a draft. Turn retains payment and final confirmation.
export function cardShortcut(view: PlayerView, section: CardSection, name: string, draft: Draft) {
  const index = cardOption(view, section, name);
  if (index < 0) return;
  const project = section === 'hand';
  if (!project && usedActions(view)?.includes(name) !== false) return;
  if (!(project ? view.cardsInHand : view.thisPlayer.tableau).some(card => card.name === name && !card.isDisabled)) return;
  if (draft.index !== undefined && (draft.index !== index || draft.children?.[index]?.cards?.length)) {
    return {label: 'Resume turn', draft};
  }
  // Change can leave a nested selection and payment saved behind the action menu.
  if (draft.children?.[index]?.cards?.length) return {label: 'Resume turn', draft: {...draft, index}};
  return {
    label: project ? 'Play card' : 'Use action',
    draft: {...draft, index, children: {...draft.children, [index]: {cards: [name]}}},
  };
}

export function storedAmount(count: number, resource?: string) {
  const unit = resource === 'Science' ? 'science resource' : resource === 'Director' ? 'Director'
    : resource?.toLowerCase() || 'resource';
  return count + ' ' + unit + (count === 1 ? '' : 's');
}

// Match only complete, unambiguous option titles from the supported deck.
// Generic add-resource choices and variable spends do not identify a source.
const spends = new Map<string, [string, string, number]>([
  ['Remove 2 microbes to raise temperature 1 step', ['GHG Producing Bacteria', 'Microbes', 2]],
  ['Remove 2 microbes to raise oxygen level 1 step', ['Regolith Eaters', 'Microbes', 2]],
  ['Remove 3 microbes to increase your terraform rating 1 step', ['Nitrite Reducing Bacteria', 'Microbes', 3]],
  ['Remove a science resource from this card to draw a card', ['Olympus Conference', 'Science', 1]],
  ['Spend 1 science resource here to gain 1 standard resource', ['Applied Science', 'Science', 1]],
  ['Spend 1 science resource here to gain 1 resource on ANY CARD WITH A RESOURCE.', ['Applied Science', 'Science', 1]],
]);

export function storedChange(prompt: Prompt, view: PlayerView) {
  if (prompt.type === 'option' && typeof prompt.title === 'string') {
    const spend = spends.get(prompt.title);
    if (!spend) return;
    const [name, unit, amount] = spend;
    const count = view.thisPlayer.tableau.find(c => c.name === name)?.resources;
    return count !== undefined && count >= amount ? unit + ' · ' + count + ' → ' + (count - amount) : undefined;
  }
  if (prompt.type !== 'card' || prompt.min !== 0 || prompt.max !== 1 || prompt.buttonLabel !== 'Buy' ||
      typeof prompt.title === 'string' || !/^Would you like (?:to )?pay 12 M€ and one Director to play /.test(prompt.title.message)) return;
  const count = view.thisPlayer.tableau.find(c => c.name === 'Board of Directors')?.resources;
  return count && count > 0 ? 'Directors · ' + count + ' → ' + (count - 1) : undefined;
}

function requirementLabel(req: PlayCheck['requirements'][number]) {
  const {kind, current, target, max} = req;
  const unit = kind === 'temperature' ? '°C' : kind === 'oxygen' ? '%' : '';
  const name = unit ? '' : kind === 'oceans' && target === 1 ? ' ocean' : ' ' + (target !== 1 && kind.endsWith(' tag') ? kind + 's' : kind);
  const delta = Math.abs(target - current) / (kind === 'temperature' ? 2 : 1);
  const short = (max ? 'Max ' : 'Needs ') + target + unit + name;
  const gap = unit || kind === 'oceans' ? delta + (delta === 1 ? ' step' : ' steps') + (max ? ' over' : ' short') : '';
  return {short, detail: [short, 'Now ' + current + unit, !req.satisfied && gap].filter(Boolean).join(' · ')};
}

export function playLabels(check?: PlayCheck) {
  if (!check) return;
  const blockers: string[] = [];
  const details: string[] = [];
  check.requirements.forEach(req => {
    const {short, detail} = requirementLabel(req);
    details.push(detail);
    if (!req.satisfied && !check.playable) blockers.push(short);
  });
  if (!check.playable) {
    const other = [
      check.shortfall && check.shortfall + ' M€ short',
      check.reserveMissing && 'Missing required resources',
      check.combinedTagsMissing && 'Needs all tags',
    ].filter((v): v is string => typeof v === 'string');
    blockers.push(...other);
    details.push(...other);
  }
  return {label: check.playable ? 'Playable' : blockers.join(' · ') || 'Cannot play now', details};
}

export function nextCards(selected: string[], card: Card, max: number): string[] {
  if (!max || card.isDisabled) return selected;
  if (selected.includes(card.name)) return selected.filter(name => name !== card.name);
  if (max === 1) return [card.name];
  return selected.length < max ? [...selected, card.name] : selected;
}
