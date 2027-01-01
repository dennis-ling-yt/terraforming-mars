import React from 'react';
import type {LayoutChangeEvent, LayoutRectangle, StyleProp, ViewStyle} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Text, View} from './Phone';
import {cardInfo} from './cards';
import ActivityLine, {CardLink} from './ActivityLine';
import {type DisplayEntry, type Seat, cardResource, ownVerb, payments} from './activitySummary';
import {actorLine, byCard, splitEffects, verifiedParts, type Counted} from './activityGroups';
import {standardDescriptions} from './effects';
import {cardName, type ActionEffect, type ActivityEntry, type Space, type TileGain} from './game';
import {boardArt} from './boardArt';
import {BoardIcon} from './GameIcon';
import {ProductionIcon} from './CardFace';
import {c, layout, type} from './design';
import {Control} from './UI';
import {guardNextPress} from './turnDraft';
import {tileNames, activityPlacement, placementTarget, spaceName, type PlacementLink} from './presentation';
import {CardDetails, credits, useDetailFocus, useSheet} from './CardRow';
import {NamedPlayer, PlayerInText} from './NamedPlayer';
import {playerName} from './computers';
import {activityText} from './promptWords';

// A reference to a source on a later gain is not a second play of that card.
export function actionCard(entry: DisplayEntry) {
  if (entry.display) {
    const {card: name, title, play} = entry.display;
    if (!name) return;
    const printed = !!cardInfo(name).type;
    if (!printed && !Object.hasOwn(standardDescriptions, name)) return;
    return {name, printed: !!play && printed, verb: title};
  }
  const parts = verifiedParts(entry);
  if (entry.private || !parts) return;
  const [lead, ref] = parts;
  if (!lead || lead.card || lead.icon || !ref?.card || ref.card !== ref.text) return;
  const name = ref.card;
  const printed = !!cardInfo(name).type;
  if (!printed && !Object.hasOwn(standardDescriptions, name)) return;
  const verb = lead.text.endsWith(' played ') ? 'Played' :
    lead.text.endsWith(' took the first action of ') || lead.text.endsWith(' used ') ? 'Used' : undefined;
  if (!verb) return;
  return {name, printed, verb: printed || name === 'Sell Patents' ? verb : 'Built'};
}

// Older logs can name a play and its actual payment without recording any resulting gains.
export function describedAction(entry: ActivityEntry, card = actionCard(entry)) {
  const h = entry.history;
  return !entry.private && (!!h?.effects || (!!card && h?.role === 'action' &&
    (h.cost === undefined ? !entry.text.includes(' [ ') || !!h.paid :
      Number.isSafeInteger(h.cost) && h.cost > 0 && !h.paid)));
}

const row = {flexDirection: 'row', alignItems: 'center', gap: 6} as const;

// The printed production box is 25 points tall. Extend links into the surrounding padding.
const line = 26;
const titleHeight = 18;
const resultType = {...type.strong, lineHeight: titleHeight};
const titleInset = (layout.tap - titleHeight) / 2;
const inset = (layout.tap - line) / 2;
const wrap = {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 2, maxWidth: '100%'} as const;

export function tileArt(tileType: number) {
  const tile = tileNames[tileType]?.toLowerCase();
  const symbol = 'tile-' + tile?.replaceAll(' ', '-');
  return ['greenery', 'oceans', 'city'][tileType] ?? (Object.hasOwn(boardArt, symbol) ? symbol : tile ?? 'Tile');
}

type TileEffect = Extract<ActionEffect, {kind: 'tile'}>;
type Targets = {
  names: Record<string, string>;
  spaces: Space[];
  locate: (target: PlacementLink) => void;
  tiles: PlacementLink[];
};

// In a row that wraps, a phone centers a link without its margins, so one with uneven margins misses its line. Its end keeps both.
const onLine = {alignSelf: 'flex-end'} as const;

// Only remove the facing insets of links that share actual screen space.
const extended = {minHeight: layout.tap, marginVertical: -inset};
const below = {...onLine, minHeight: layout.tap - inset, marginBottom: -inset, paddingBottom: inset};
function useRecapLinks(spaces: PlacementLink[]) {
  const [frames, setFrames] = React.useState<Record<string, LayoutRectangle & {parent?: string}>>({});
  const measure = (key: string, parent?: string) => spaces.length ? (event: LayoutChangeEvent) => {
    const rect = event.nativeEvent.layout;
    setFrames(previous => {
      const last = previous[key];
      if (last && last.parent === parent && last.x === rect.x && last.y === rect.y && last.width === rect.width && last.height === rect.height) return previous;
      return {...previous, [key]: {...rect, parent}};
    });
  } : undefined;
  const tiles = spaces.flatMap(({id}) => {
    const r = frames[id];
    if (!r) return [];
    const group = r.parent ? frames[r.parent] : undefined;
    const outer = group?.parent ? frames[group.parent] : undefined;
    return [{...r, id, x: r.x + (group?.x ?? 0) + (outer?.x ?? 0), y: r.y + (group?.y ?? 0) + (outer?.y ?? 0)}];
  });
  const links = frames.title ? [...tiles, {...frames.title, id: 'title'}] : tiles;
  function bounds(id: string) {
    const rect = links.find(link => link.id === id);
    if (!rect) return;
    const near = links.filter(link => link.x < rect.x + rect.width && rect.x < link.x + link.width);
    const above = near.some(link => link.y < rect.y && link.y + Math.max(link.height, layout.tap) > rect.y);
    const below = near.some(link => link.y > rect.y && link.y < rect.y + Math.max(rect.height, layout.tap));
    if (!above && !below) return;
    const height = layout.tap - (above ? inset : 0) - (below ? inset : 0);
    return {...id === 'title' && onLine, minHeight: height, height: id === 'title' ? undefined : height,
      marginTop: above ? 0 : -inset, marginBottom: below ? 0 : -inset,
      paddingTop: above ? 0 : inset, paddingBottom: below ? 0 : inset};
  }
  return {measure, bounds};
}

// Finds the placement that a tile still opens. Another tile can have replaced it.
function tileLink(effect: TileEffect, tiles: PlacementLink[], spaces: Space[]) {
  return tiles.find(t => t.id === effect.space && spaces.find(s => s.id === t.id)?.tileType === effect.tileType && placementTarget(spaces, t));
}

export function Tile({effect, tiles, spaces, locate, justifyContent, target, owner}: Targets & {
  owner?: string;
  target?: ViewStyle; justifyContent: 'flex-start' | 'flex-end'; effect: TileEffect;
}) {
  const prefix = owner ? owner + ', ' : '';
  const tile = tileNames[effect.tileType]?.toLowerCase();
  const space = spaces.find(s => s.id === effect.space);
  const link = tileLink(effect, tiles, spaces);
  const at = spaceName(space ?? {id: effect.space});
  const place = tile === 'ocean' || tiles.length > 1 ? ' ' + at : '';
  const content = <><BoardIcon name={tileArt(effect.tileType)} size={20} /><Text style={[resultType, {color: link ? c.revision : c.body}]}>{at}</Text></>;
  return link ? <Control onPress={guardNextPress(() => locate(link))} accessibilityRole="link"
    accessibilityLabel={prefix + 'Show ' + tile + place + ' on Mars'} style={[row, {gap: 3, justifyContent}, target]}>{content}</Control>
    : <View pointerEvents="none" accessible accessibilityLabel={prefix + tile + ' ' + at}
      style={[row, {gap: 3}]}>{content}</View>;
}

// An older play can carry its own exact payment and a verified placement. Never infer an effect from card text.
function recordedResults(entry: DisplayEntry, targets: Pick<Targets, 'spaces' | 'locate'>) {
  const gains = entry.display?.changes ?? [];
  const h = entry.history;
  if (h?.effects) return [...h.effects, ...gains];
  if (!h?.actor || h.role !== 'action' && !entry.display?.play) return gains;
  const items = [...payments(entry), ...gains];
  const placement = activityPlacement(entry, targets.spaces, h.actor, targets.locate);
  if (placement && h.tile) items.push({kind: 'tile', player: h.actor, tileType: placement.tile, space: h.tile.id});
  return items;
}

type Targeted = Targets & {entry: DisplayEntry};

const seatOf = (names: Targets['names'], color: string): Seat => ({color, name: names[color] ?? color});

function Amount({effect: e, other, label, compact, linked}: {
  effect: Counted | TileGain; other?: Seat; label?: React.ReactNode; compact?: boolean; linked?: boolean;
}) {
  const unit = 'unit' in e ? e.unit : e.kind === 'draw' ? 'cards' : 'tr';
  const image = e.kind === 'resource' ? 'res-' + unit : e.kind === 'payment' && !Object.hasOwn(boardArt, unit) ? 'res-' + cardResource(unit) : unit;
  const amount = (e.amount > 0 ? '+' : '') + e.amount + (unit === 'temperature' ? '°C' : '');
  const spokenUnit = Math.abs(e.amount) === 1 && (e.kind === 'draw' || unit === 'oceans') ? unit.slice(0, -1) : unit === 'spireScience' ? cardResource(unit) : unit;
  const speech = [other && playerName(other.name), e.kind === 'payment' && 'paid', amount, spokenUnit, e.kind === 'production' && 'production'].filter(Boolean).join(' ');
  return <View pointerEvents="none" accessible accessibilityLabel={speech}
    style={[row, {gap: compact ? 1 : 3, minHeight: line, maxWidth: '100%'}, linked && extended]}>
    {label}
    <Text style={[resultType, {color: e.amount < 0 ? c.hot : c.mint}]}>{amount}</Text>
    {e.kind === 'production' ? <ProductionIcon name={unit} size={19} /> : <BoardIcon name={Object.hasOwn(boardArt, image) ? image : unit} size={19} />}
  </View>;
}

const arrow = <Ionicons name="arrow-forward" size={15} color={c.muted} accessible={false} allowFontScaling={false} />;

function CompactResults({entry, links, ...targets}: Targeted & {links: ReturnType<typeof useRecapLinks>}) {
  const actor = entry.display?.actor ?? entry.history?.actor;
  const effects = recordedResults(entry, targets);
  const costs = effects.filter(e => e.kind === 'payment');

  // A tile closes the line.
  const gains = effects.filter(e => e.kind !== 'payment').sort((a, b) => Number(a.kind === 'tile') - Number(b.kind === 'tile'));
  const own: typeof gains = [];
  const others = new Map<string, typeof gains>();
  for (const effect of gains) {
    if (!('player' in effect) || effect.player === actor) own.push(effect);
    else others.set(effect.player, [...(others.get(effect.player) ?? []), effect]);
  }
  const linked = targets.tiles.length > 0;
  const sections = [costs, own, ...others.values()].map((side, i) => {
    if (!side.length) return null;
    const inline = i === 1 && !costs.length;
    const group = inline || !i ? undefined : 'gains' + i;
    const items = side.map((e, j) => {
      const other = 'player' in e && e.player !== actor ? seatOf(targets.names, e.player) : undefined;
      const label = other && (!i || !j) ? <NamedPlayer small {...other} /> : null;
      if (e.kind !== 'tile') return <Amount key={j} compact effect={e} other={other} label={label} linked={linked} />;
      return <View key={j} pointerEvents="box-none" onLayout={links.measure(e.space, group)}
        style={[row, {minHeight: line, maxWidth: '100%'}, linked && extended]}>
        {label}
        <Tile owner={other && playerName(other.name)} target={links.bounds(e.space) ?? extended} effect={e} justifyContent="flex-end" {...targets} />
      </View>;
    });
    if (inline) return items;
    const split = !i && items.length > 1;
    return <React.Fragment key={i}>
      {split && items.slice(0, -1)}
      <View pointerEvents={i ? 'box-none' : 'none'} onLayout={group && side.some(e => e.kind === 'tile') ? links.measure(group, i > 1 ? 'others' : undefined) : undefined}
        style={[wrap, {justifyContent: 'flex-end', minHeight: line}, linked && !i && {...extended, alignContent: 'center'}]}>
        {split ? items.at(-1) : items}
        {!i && !!gains.length && arrow}
      </View>
    </React.Fragment>;
  });
  return <>
    {sections[0]}
    {sections[1]}
    {!!others.size && <View pointerEvents="box-none" style={[wrap, {justifyContent: 'flex-end', columnGap: 10, marginLeft: 4}]}
      onLayout={linked && gains.some(e => e.kind === 'tile' && e.player !== actor) ? links.measure('others') : undefined}>
      {sections.slice(2)}
    </View>}
  </>;
}

const formula = [wrap, {columnGap: 8, minHeight: line, alignContent: 'center'}] as const;

// Reaches the minimum width over the amounts after a short position or card name, so the gap before them stays the same.
const reach = {paddingRight: 20, marginRight: -20};

const known = (name: string) => !!cardInfo(name).type;

// Names the card that holds a resource. A card that this app does not know has nothing to open.
function Holder({name, owner, target}: {name: string; owner?: string; target?: ViewStyle}) {
  // A long name is wide enough by itself, and more could cover the printed card beside it.
  const style = target && name.length > 7 ? {...target, paddingRight: 0, marginRight: 0} : target;
  return known(name) ? <CardLink name={name} owner={owner} history flat style={style} /> :
    <Text pointerEvents="none" accessibilityLabel={[owner, cardName(name)].filter(Boolean).join(', ')} style={type.body}>{cardName(name)}</Text>;
}

// Total the action first, then list each placement, each other card and each other player on a separate line.
function HistoryResults({entry, underLink, ...targets}: Targeted & {underLink: boolean}) {
  const actor = entry.display?.actor ?? entry.history?.actor;
  const {costs, gains, tiles, others} = splitEffects(recordedResults(entry, targets), actor);
  const own = byCard(gains);
  const summary = !!costs.length || !!own.plain.length;
  if (!summary && !gains.length && !tiles.length && !others.length) return null;

  // Lines with a link stand together, so that every link can reach over a line that has none.
  const rivals = others.map(([color, changes]) => ({...seatOf(targets.names, color), ...byCard(changes)}))
    .map(rival => ({...rival, links: rival.cards.filter(([name]) => known(name)).length}))
    .sort((a, b) => Number(!a.links) - Number(!b.links));
  const linked = rivals.filter(r => r.links).length;
  const opens = (e: TileEffect) => !!tileLink(e, targets.tiles, targets.spaces);
  const count = tiles.filter(opens).length + own.cards.filter(([name]) => known(name)).length + linked;
  const [note] = entry.notes ?? [];
  const follows = linked === rivals.length && !!note && !note.private && !!note.parts?.some(p => p.card);

  // A link between two others cannot reach past its own line, so all lines of such an action move apart evenly.
  const afterLink = underLink && !summary;
  const tight = count + Number(afterLink) + Number(follows) > 2;
  const rowGap = layout.near - line;
  const between = tight ? rowGap / 2 : 0;

  // The lines of one action stay close, so its links reach over the lines around them that cannot be tapped.
  // The last one can need part of the space before the next entry.
  let placed = 0;
  function reachOf(link: boolean): {style: StyleProp<ViewStyle>; target?: ViewStyle} {
    if (!link) return {style: formula};
    const i = placed++;
    const up = !i && !afterLink;
    const down = i === count - 1 && !follows;
    const above = up ? inset * 2 - between : between;
    const below = down ? (up ? inset : inset * 2 - between) : between;
    return {style: [formula, !up && down && linked === rivals.length && {marginBottom: 8}],
      target: {...onLine, minHeight: line + above + below, marginTop: -above, paddingTop: above, marginBottom: -below, paddingBottom: below, ...reach}};
  }
  return <View pointerEvents="box-none" style={tight ? {rowGap, marginTop: afterLink ? rowGap - 2 : 0, marginBottom: follows ? rowGap - 2 : 0} : {gap: 2}}>
    {summary && <View testID="history.summary" pointerEvents="none" style={formula}>
      {costs.map((e, i) => <Amount key={'cost' + i} effect={e} />)}
      {!!costs.length && !!own.plain.length && arrow}
      {own.plain.map((e, i) => <Amount key={i} effect={e} />)}
    </View>}
    {tiles.map(e => {
      const other = e.player === actor ? undefined : seatOf(targets.names, e.player);
      const {style, target} = reachOf(opens(e));
      return <View key={e.space} testID="history.placement" pointerEvents="box-none" style={style}>
        {other && <NamedPlayer small {...other} />}
        <Tile owner={other && playerName(other.name)} effect={e} justifyContent="flex-start" {...targets} target={target} />
        {e.gains?.map((gain, j) => <Amount key={j} effect={gain} />)}
      </View>;
    })}
    {own.cards.map(([name, changes]) => {
      const {style, target} = reachOf(known(name));
      return <View key={name} testID="history.card" pointerEvents="box-none" style={style}>
        <Holder name={name} target={target} />
        {changes.map((e, j) => <Amount key={j} effect={e} />)}
      </View>;
    })}
    {rivals.map(({plain, cards, links, ...other}) => {
      const {style, target} = reachOf(!!links);

      // Several links on one line can wrap below each other, so each keeps to its own height.
      const alone = links === 1;
      return <View key={other.color} testID="history.other" pointerEvents={links ? 'box-none' : 'none'} style={[alone ? style : formula, {columnGap: 16}]}>
        <View pointerEvents="none" style={formula}>
          <NamedPlayer quiet {...other} />
          {plain.map((e, j) => <Amount key={j} effect={e} other={other} />)}
        </View>
        {cards.map(([name, changes]) => <View key={name} pointerEvents="box-none" style={formula}>
          <Holder name={name} owner={playerName(other.name)} target={alone ? target : undefined} />
          {changes.map((e, j) => <Amount key={j} effect={e} />)}
        </View>)}
      </View>;
    })}
  </View>;
}

// Only the seat that owns the cards receives their names.
function ownCards(note: ActivityEntry) {
  const names = verifiedParts(note)?.filter(p => p.card).map(p => p.text).join(', ');
  const verb = ownVerb(note.text);
  return 'Only you · ' + (verb === 'discarded' ? 'Discarded ' : verb === 'drew' ? 'Drew ' : '') + names;
}

// Recap gives an action one line, so it leaves out the names of drawn cards that the line already counts.
// Only the totals of the action count them. Lines that joined it later can be about other cards.
function countedDraw({history, notes = []}: DisplayEntry, note: DisplayEntry) {
  const player = note.display?.actor;
  const names = (n: DisplayEntry) => !n.private && n.display?.title === 'drew' && n.display.actor === player ?
    verifiedParts(n)?.filter(p => p.card).length ?? 0 : 0;
  const drawn = (history?.effects ?? []).reduce((total, e) => total + (e.kind === 'draw' && e.player === player ? e.amount : 0), 0);
  return names(note) > 0 && drawn >= notes.reduce((total, n) => total + names(n), 0);
}

export function ActionResults({entry, compact, attached, ...targets}: Targets & {entry: DisplayEntry; compact?: boolean; attached?: boolean}) {
  const {display, notes} = entry;
  return <>
    {display?.references ? <ActivityLine entry={actorLine(entry, entry.by)} history flat close={!compact} /> :
      <ActionRow entry={entry} compact={compact} attached={attached} {...targets} />}
    {(compact ? notes?.filter(note => !countedDraw(entry, note)) : notes)?.map((note, i) => note.private ? <Text key={i} pointerEvents="none" style={type.small}>{ownCards(note)}</Text> :
      <View key={i} pointerEvents="box-none" style={compact && !note.display?.references && {marginTop: -inset}}><ActionResults attached={compact} entry={note} compact={compact} {...targets} tiles={[]} /></View>)}
  </>;
}

// Marks the other player whom a title names.
function Title({text, rival}: {text: string; rival?: Seat}) {
  const end = rival && text.endsWith(rival.name + '’s') ? '’s' : '';
  if (!rival || !text.endsWith(rival.name + end)) return activityText(text);
  return <>{activityText(text.slice(0, -(rival.name + end).length))}<PlayerInText {...rival} />{end}</>;
}

function ActionRow({entry, compact, attached, ...targets}: Targets & {entry: DisplayEntry; compact?: boolean; attached?: boolean}) {
  const card = actionCard(entry);
  const price = entry.history?.effects || compact && entry.display?.changes ? undefined : entry.history?.cost;
  const label = card?.name === 'Sell Patents' ? card.verb : card && cardName(card.name);

  // Rechecking an old placement can change the results without changing the card.
  const [open, setOpen] = useSheet(JSON.stringify([entry.timestamp, entry.text, card?.name,
    entry.history?.actor, entry.history?.turn, entry.history?.action]));
  const trigger = useDetailFocus(open);
  const verb = card?.name === 'Sell Patents' ? '' : card?.verb ?? '';
  const reference = entry.display && !entry.display.play && verb && verb !== 'From' ? activityText(verb) + ' ' : '';
  const at = entry.display?.space;
  const plain = entry.display ? [entry.display.title, entry.display.card,
    at && 'at ' + spaceName(targets.spaces.find(s => s.id === at) ?? {id: at})].filter(Boolean).join(' ') : actorLine(entry, entry.by).text;
  const title = card ? <Text style={[type.body, {lineHeight: titleHeight}]}>{!!verb && <><Title text={verb} rival={entry.display?.rival} /> </>}<Text style={{color: c.revision, fontWeight: '600'}}>{label}</Text></Text>
    : <Text style={[type.body, {lineHeight: titleHeight, maxWidth: '100%'}, compact && {marginRight: 'auto'}]}><Title text={plain} rival={entry.display?.rival} /></Text>;
  const inlinePrice = !!card && !compact && price !== undefined && !entry.history?.tile && !entry.display?.changes?.length;
  const links = useRecapLinks(compact ? targets.tiles : []);
  const linksBelow = !!targets.tiles.length || !!entry.display?.changes?.some(e => e.kind === 'resource' && e.on);
  const historyLink = linksBelow ? {paddingTop: titleInset * 2, marginTop: -titleInset * 2} :
    {paddingVertical: titleInset, marginVertical: -titleInset};
  const titled = !!card && (compact || !card.printed || price !== undefined && !entry.history?.tile);
  const results = compact ? <CompactResults links={links} entry={entry} {...targets} /> :
    <HistoryResults entry={entry} underLink={titled} {...targets} />;
  return <View pointerEvents="box-none" style={compact ? [wrap, {justifyContent: 'flex-end', alignContent: 'center', paddingVertical: inset, minHeight: layout.tap}] : {gap: 2}}>
    {titled ? <Control ref={trigger} onLayout={links.measure('title')} accessibilityRole="link"
      accessibilityLabel={reference + label + (Object.hasOwn(standardDescriptions, card.name) ? ', Standard project' : '') + (price !== undefined ? ', ' + credits(price) : '')}
      onPress={guardNextPress(() => setOpen(true))}
      style={[{maxWidth: '100%', justifyContent: 'center'},
        !compact && !inlinePrice && historyLink,
        inlinePrice && {alignSelf: 'flex-start'},
        compact && {marginRight: 'auto'}, compact && (attached ? below : links.bounds('title') ?? extended)]}>
      {inlinePrice ? <View style={{gap: 2}}>{title}{results}</View> : title}
    </Control> : title}
    {!inlinePrice && results}
    {card && open && <CardDetails card={{name: card.name}} onClose={() => setOpen(false)} />}
  </View>;
}
